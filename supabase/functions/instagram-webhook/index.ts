import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts'
import { verifyMetaWebhookSignature } from '../_shared/crypto.ts'
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts'
import { findMatchingTriggersForEvent } from '../_shared/triggerMatcher.ts'

export interface NormalizedWebhookEvent {
  igAccountExternalId: string
  eventType:
    | 'comment_created'
    | 'dm_received'
    | 'postback_received'
    | 'story_reply'
    | 'story_mention'
    | 'unknown'
  externalEventId: string | null
  normalizedEvent: Record<string, unknown>
}

export function normalizeMetaWebhookPayload(
  payload: Record<string, unknown>,
): NormalizedWebhookEvent[] {
  const entries = Array.isArray(payload.entry)
    ? (payload.entry as Array<Record<string, unknown>>)
    : []
  const events: NormalizedWebhookEvent[] = []

  for (const entry of entries) {
    const entryAccountId = String(entry.id ?? '')

    // 1. Changes array (comments, live_comments, etc.)
    const changes = Array.isArray(entry.changes)
      ? (entry.changes as Array<Record<string, unknown>>)
      : []

    for (const change of changes) {
      const field = String(change.field ?? '')
      const value = (change.value ?? {}) as Record<string, unknown>

      if (field === 'comments' || field === 'live_comments') {
        const from = (value.from ?? {}) as Record<string, unknown>
        const media = (value.media ?? {}) as Record<string, unknown>
        const commentId = value.id ? String(value.id) : null
        const fromId = String(from.id ?? '')

        const isSelfComment = Boolean(
          fromId && entryAccountId && fromId === entryAccountId,
        )

        events.push({
          igAccountExternalId: entryAccountId,
          eventType: 'comment_created',
          externalEventId: commentId,
          normalizedEvent: {
            commentId,
            parentId: value.parent_id ? String(value.parent_id) : null,
            text: String(value.text ?? ''),
            mediaId: media.id ? String(media.id) : null,
            mediaProductType: media.media_product_type
              ? String(media.media_product_type)
              : null,
            senderIgUserId: fromId,
            senderUsername: from.username ? String(from.username) : null,
            isSelfComment,
            createdAt: value.timestamp
              ? new Date(Number(value.timestamp) * 1000).toISOString()
              : new Date().toISOString(),
          },
        })
      }
    }

    // 2. Messaging array (DMs, postbacks, story replies, story mentions)
    const messaging = Array.isArray(entry.messaging)
      ? (entry.messaging as Array<Record<string, unknown>>)
      : []

    for (const msgEvent of messaging) {
      const sender = (msgEvent.sender ?? {}) as Record<string, unknown>
      const recipient = (msgEvent.recipient ?? {}) as Record<string, unknown>
      const senderId = String(sender.id ?? '')
      const recipientId = String(recipient.id ?? entryAccountId)

      if (!senderId || senderId === entryAccountId) {
        continue
      }

      const ts = msgEvent.timestamp
        ? new Date(Number(msgEvent.timestamp)).toISOString()
        : new Date().toISOString()

      const postback =
        msgEvent.postback && typeof msgEvent.postback === 'object'
          ? (msgEvent.postback as Record<string, unknown>)
          : null

      if (postback) {
        const mid = postback.mid
          ? String(postback.mid)
          : `pb_${senderId}_${String(msgEvent.timestamp ?? Date.now())}`
        const title = String(postback.title ?? '')
        const pbPayload = String(postback.payload ?? '')

        events.push({
          igAccountExternalId: recipientId || entryAccountId,
          eventType: 'postback_received',
          externalEventId: mid,
          normalizedEvent: {
            messageId: mid,
            text: title,
            postbackTitle: title,
            postbackPayload: pbPayload,
            senderIgUserId: senderId,
            recipientIgUserId: recipientId,
            createdAt: ts,
          },
        })
        continue
      }

      const message = (msgEvent.message ?? {}) as Record<string, unknown>
      if (!message || message.is_echo === true) {
        continue
      }

      const attachments = Array.isArray(message.attachments)
        ? (message.attachments as Array<Record<string, unknown>>)
        : []
      const replyTo = (message.reply_to ?? {}) as Record<string, unknown>
      const quickReply =
        message.quick_reply && typeof message.quick_reply === 'object'
          ? (message.quick_reply as Record<string, unknown>)
          : null
      const hasStoryReply = Boolean(replyTo.story)
      const hasStoryMention = attachments.some(
        (att) => att.type === 'story_mention',
      )

      const eventType: NormalizedWebhookEvent['eventType'] = hasStoryReply
        ? 'story_reply'
        : hasStoryMention
          ? 'story_mention'
          : 'dm_received'

      const mid = message.mid ? String(message.mid) : null

      events.push({
        igAccountExternalId: recipientId || entryAccountId,
        eventType,
        externalEventId: mid,
        normalizedEvent: {
          messageId: mid,
          text: String(message.text ?? ''),
          quickReplyPayload: quickReply?.payload
            ? String(quickReply.payload)
            : null,
          senderIgUserId: senderId,
          recipientIgUserId: recipientId,
          replyToStory: replyTo.story ?? null,
          attachments,
          createdAt: ts,
        },
      })
    }
  }

  return events
}

async function triggerExecutorAsync(webhookEventIds: string[]) {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceKey || webhookEventIds.length === 0) return

  const executorUrl = `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/automation-executor`
  for (const webhookEventId of webhookEventIds) {
    try {
      const res = await fetch(executorUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serviceKey}`,
          'x-internal-executor-key': serviceKey,
        },
        body: JSON.stringify({ webhookEventId }),
      })
      if (!res.ok) {
        console.error(
          'automation-executor returned error:',
          res.status,
          await res.text(),
        )
      }
    } catch (err) {
      console.error('Failed to invoke automation-executor:', err)
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  // GET: Meta Webhook Subscription Verification
  if (req.method === 'GET') {
    const url = new URL(req.url)
    const mode = url.searchParams.get('hub.mode')
    const token = url.searchParams.get('hub.verify_token')
    const challenge = url.searchParams.get('hub.challenge')
    const expectedToken = Deno.env.get('META_WEBHOOK_VERIFY_TOKEN')

    if (
      mode === 'subscribe' &&
      expectedToken &&
      token === expectedToken &&
      challenge !== null
    ) {
      return new Response(challenge, {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      })
    }
    return errorResponse('Webhook verification failed', 403, 'VERIFICATION_FAILED')
  }

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405, 'METHOD_NOT_ALLOWED')
  }

  try {
    const candidateSecrets = [
      Deno.env.get('META_APP_SECRET')?.trim(),
      Deno.env.get('META_INSTAGRAM_APP_SECRET')?.trim(),
    ].filter((s): s is string => Boolean(s))

    if (candidateSecrets.length === 0) {
      return errorResponse(
        'META_APP_SECRET is not configured',
        500,
        'MISSING_SECRET',
      )
    }

    const rawBytes = new Uint8Array(await req.arrayBuffer())
    const signatureHeader = req.headers.get('X-Hub-Signature-256')
    let isValidSig = false
    for (const secret of candidateSecrets) {
      if (await verifyMetaWebhookSignature(rawBytes, signatureHeader, secret)) {
        isValidSig = true
        break
      }
    }

    if (!isValidSig) {
      console.warn('Webhook signature verification failed', {
        hasSignatureHeader: Boolean(signatureHeader),
        secretCount: candidateSecrets.length,
      })
      return errorResponse('Invalid webhook signature', 401, 'INVALID_SIGNATURE')
    }

    const rawText = new TextDecoder().decode(rawBytes)
    const payload = JSON.parse(rawText) as Record<string, unknown>

    if (payload.object !== 'instagram') {
      return jsonResponse({ received: true, ignored: true })
    }

    const normalizedEvents = normalizeMetaWebhookPayload(payload)
    const admin = getSupabaseAdmin()
    const insertedIds: string[] = []

    for (const evt of normalizedEvents) {
      const isSelfComment = Boolean(evt.normalizedEvent.isSelfComment)
      if (isSelfComment) {
        continue
      }

      const { data: account } = await admin
        .from('instagram_accounts')
        .select('id, workspace_id')
        .or(
          `ig_user_id.eq.${evt.igAccountExternalId},ig_scoped_id.eq.${evt.igAccountExternalId}`,
        )
        .eq('status', 'connected')
        .maybeSingle()

      if (!account) {
        continue
      }

      // Skip storing non-matching comments or calling automation-executor for them
      if (evt.eventType === 'comment_created') {
        const { matches } = await findMatchingTriggersForEvent(admin, {
          workspaceId: account.workspace_id,
          instagramAccountId: account.id,
          eventType: evt.eventType,
          text: String(evt.normalizedEvent.text ?? ''),
          mediaId: evt.normalizedEvent.mediaId
            ? String(evt.normalizedEvent.mediaId)
            : null,
          mediaProductType: evt.normalizedEvent.mediaProductType
            ? String(evt.normalizedEvent.mediaProductType)
            : null,
        })
        if (matches.length === 0) {
          continue
        }
      }

      const { data: inserted, error: insertErr } = await admin
        .from('webhook_events')
        .insert({
          workspace_id: account.workspace_id,
          instagram_account_id: account.id,
          ig_account_external_id: evt.igAccountExternalId,
          event_type: evt.eventType,
          external_event_id: evt.externalEventId,
          payload: {},
          normalized_event: evt.normalizedEvent,
          status: 'pending',
          error_message: null,
        })
        .select('id')
        .maybeSingle()

      // Unique constraint violation (23505) = duplicate event, safely ignore
      if (insertErr) {
        if (insertErr.code !== '23505') {
          console.error('Webhook persistence error:', insertErr)
        }
        continue
      }

      if (inserted?.id) {
        insertedIds.push(inserted.id)
      }
    }

    // Dispatch lightweight background processing without blocking webhook ACK
    if (insertedIds.length > 0) {
      const edgeRuntime = (globalThis as unknown as {
        EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void }
      }).EdgeRuntime

      if (edgeRuntime?.waitUntil) {
        edgeRuntime.waitUntil(triggerExecutorAsync(insertedIds))
      } else {
        await triggerExecutorAsync(insertedIds)
      }
    }

    return jsonResponse({ received: true, queued: insertedIds.length })
  } catch (err) {
    console.error('Webhook handling error:', err)
    return errorResponse('Invalid webhook request', 400)
  }
})
