import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts'
import { decryptSecret } from '../_shared/crypto.ts'
import { createAiProvider } from '../_shared/aiProvider.ts'
import {
  buildAutomationMessage,
  isWithinSevenDayPrivateReplyWindow,
  isWithinTwentyFourHourMessagingWindow,
  pickRandomPublicReply,
  type LinkDisplayStyle,
} from '../_shared/automationMatcher.ts'
import { findMatchingTriggersForEvent } from '../_shared/triggerMatcher.ts'
import {
  sendDirectMessage,
  sendPrivateCommentReply,
  sendPublicCommentReply,
} from '../_shared/metaApi.ts'
import { refundDmQuota, reserveDmQuota } from '../_shared/dmQuota.ts'
import {
  getSupabaseAdmin,
  requireAuthenticatedUser,
  requireWorkspaceRole,
} from '../_shared/supabaseAdmin.ts'

async function resolveAccessToken(
  admin: ReturnType<typeof getSupabaseAdmin>,
  accountId: string,
): Promise<string | null> {
  const encryptionKey = Deno.env.get('TOKEN_ENCRYPTION_KEY')
  if (!encryptionKey) return null
  const { data } = await admin
    .from('instagram_account_secrets')
    .select('encrypted_access_token')
    .eq('instagram_account_id', accountId)
    .maybeSingle()
  if (!data?.encrypted_access_token) return null
  return decryptSecret(data.encrypted_access_token, encryptionKey)
}

async function processWebhookEvent(
  admin: ReturnType<typeof getSupabaseAdmin>,
  webhookEventId: string,
) {
  const startedAt = Date.now()
  const { data: evt, error: evtErr } = await admin
    .from('webhook_events')
    .select('*')
    .eq('id', webhookEventId)
    .maybeSingle()

  if (evtErr || !evt) {
    throw new Error('Webhook event not found')
  }
  if (evt.status === 'processed' || evt.status === 'ignored') {
    return { skipped: true, status: evt.status }
  }
  if (!evt.workspace_id || !evt.instagram_account_id) {
    await admin
      .from('webhook_events')
      .update({ status: 'ignored', processed_at: new Date().toISOString() })
      .eq('id', evt.id)
    return { skipped: true, status: 'ignored' }
  }

  await admin
    .from('webhook_events')
    .update({ status: 'processing', attempts: (evt.attempts ?? 0) + 1 })
    .eq('id', evt.id)

  const normalized = (evt.normalized_event ?? {}) as Record<string, unknown>
  const senderIgUserId = String(normalized.senderIgUserId ?? '')
  const senderUsername = normalized.senderUsername ? String(normalized.senderUsername) : null
  const incomingText = String(normalized.text ?? '')
  const mediaId = normalized.mediaId ? String(normalized.mediaId) : null
  const commentId = normalized.commentId ? String(normalized.commentId) : null
  const messageId = normalized.messageId ? String(normalized.messageId) : null
  const createdAtIso = String(normalized.createdAt ?? evt.received_at ?? new Date().toISOString())

  // 1. Upsert Contact (never overwrite existing username with null on DM/postback)
  const { data: contact, error: contactErr } = await admin
    .from('contacts')
    .upsert(
      {
        workspace_id: evt.workspace_id,
        instagram_account_id: evt.instagram_account_id,
        ig_user_id: senderIgUserId || `anon_${evt.id}`,
        ...(senderUsername ? { username: senderUsername } : {}),
        last_interaction_at: new Date().toISOString(),
      },
      { onConflict: 'workspace_id,instagram_account_id,ig_user_id' },
    )
    .select('*')
    .single()

  if (contactErr || !contact) {
    throw new Error(contactErr?.message ?? 'Failed to upsert contact')
  }

  // 2. Upsert Conversation & log inbound message for DM / Postback / Story events
  const isDmStyleEvent =
    evt.event_type === 'dm_received' ||
    evt.event_type === 'postback_received' ||
    evt.event_type === 'story_reply' ||
    evt.event_type === 'story_mention'

  const windowExpiresAt = isDmStyleEvent
    ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
    : undefined

  const { data: conversation } = await admin
    .from('conversations')
    .upsert(
      {
        workspace_id: evt.workspace_id,
        instagram_account_id: evt.instagram_account_id,
        contact_id: contact.id,
        last_message_preview: incomingText.slice(0, 140) || `[${evt.event_type}]`,
        last_message_at: new Date().toISOString(),
        unread_count: isDmStyleEvent ? 1 : 0,
        ...(windowExpiresAt ? { window_expires_at: windowExpiresAt } : {}),
        status: 'open',
      },
      { onConflict: 'workspace_id,instagram_account_id,contact_id' },
    )
    .select('*')
    .single()

  if (isDmStyleEvent && conversation) {
    await admin.from('conversation_messages').insert({
      workspace_id: evt.workspace_id,
      conversation_id: conversation.id,
      external_message_id: messageId,
      direction: 'inbound',
      message_type:
        evt.event_type === 'story_reply'
          ? 'story_reply'
          : evt.event_type === 'story_mention'
            ? 'story_mention'
            : 'text',
      body: incomingText || `[${evt.event_type}]`,
      metadata: {},
      status: 'delivered',
    })
  }

  // 3. Find matching active automations via shared trigger matcher
  const postbackPayload = String(
    normalized.postbackPayload ?? normalized.quickReplyPayload ?? '',
  ).trim()

  const { isOpeningDmCompletion, matches: matchedAutomations } =
    await findMatchingTriggersForEvent(admin, {
      workspaceId: evt.workspace_id,
      instagramAccountId: evt.instagram_account_id,
      eventType: evt.event_type,
      text: incomingText,
      mediaId,
      mediaProductType: normalized.mediaProductType
        ? String(normalized.mediaProductType)
        : null,
      postbackPayload,
    })

  if (matchedAutomations.length === 0) {
    await admin
      .from('webhook_events')
      .update({
        status: 'processed',
        payload: {},
        normalized_event: {},
        processed_at: new Date().toISOString(),
      })
      .eq('id', evt.id)
    return { processed: true, matched: 0 }
  }

  const { data: igAccount } = await admin
    .from('instagram_accounts')
    .select('*')
    .eq('id', evt.instagram_account_id)
    .single()

  const accessToken = await resolveAccessToken(admin, evt.instagram_account_id)

  const executionResults: Array<Record<string, unknown>> = []

  for (const { automation, trigger } of matchedAutomations) {
    const automationId = String(automation.id)
    const simpleConfig = (automation.simple_config ?? {}) as Record<string, unknown>
    const externalTargetId = commentId ?? messageId ?? evt.id
    const actionsTaken: Array<Record<string, unknown>> = []

    try {
      // Dedupe / eligibility check for Comment-to-DM one-shot & 7-day rule
      if (evt.event_type === 'comment_created') {
        if (!isWithinSevenDayPrivateReplyWindow(createdAtIso)) {
          await admin.from('automation_executions').insert({
            workspace_id: evt.workspace_id,
            automation_id: automationId,
            webhook_event_id: evt.id,
            instagram_account_id: evt.instagram_account_id,
            contact_id: contact.id,
            trigger_type: String(trigger.trigger_type),
            external_target_id: externalTargetId,
            status: 'skipped',
            error_code: 'SEVEN_DAY_WINDOW_EXPIRED',
            error_message: 'Comment is older than Meta 7-day private reply limit',
            duration_ms: Date.now() - startedAt,
          })
          continue
        }

        const { data: existingSuccess } = await admin
          .from('automation_executions')
          .select('id')
          .eq('instagram_account_id', evt.instagram_account_id)
          .eq('external_target_id', externalTargetId)
          .eq('status', 'succeeded')
          .maybeSingle()

        if (existingSuccess) {
          await admin.from('automation_executions').insert({
            workspace_id: evt.workspace_id,
            automation_id: automationId,
            webhook_event_id: evt.id,
            instagram_account_id: evt.instagram_account_id,
            contact_id: contact.id,
            trigger_type: String(trigger.trigger_type),
            external_target_id: externalTargetId,
            status: 'skipped',
            error_code: 'DUPLICATE_COMMENT_REPLY',
            error_message: 'Meta allows only one private reply per comment_id',
            duration_ms: Date.now() - startedAt,
          })
          continue
        }
      } else if (
        isDmStyleEvent &&
        !isWithinTwentyFourHourMessagingWindow(conversation?.window_expires_at)
      ) {
        throw new Error('24-hour Meta messaging window expired')
      }

      // Build tracked link URL if present
      let trackedUrl = simpleConfig.trackedUrl ? String(simpleConfig.trackedUrl) : ''
      if (simpleConfig.trackedShortCode) {
        const supabaseUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/+$/, '') ?? ''
        trackedUrl = `${supabaseUrl}/functions/v1/track-redirect?code=${encodeURIComponent(
          String(simpleConfig.trackedShortCode),
        )}`
      }

      const linkStyle: LinkDisplayStyle =
        simpleConfig.linkStyle === 'text' ? 'text' : 'button'
      const linkButtonText = simpleConfig.linkButtonText
        ? String(simpleConfig.linkButtonText)
        : 'Open Link'

      const useOpeningDm =
        !isOpeningDmCompletion && Boolean(simpleConfig.openingDmEnabled)

      let replyBody: string
      let fallbackText: string
      let replyButton:
        | { type?: 'web_url'; title: string; url: string }
        | { type: 'postback'; title: string; payload: string }
        | null = null

      if (useOpeningDm) {
        const openingBuilt = buildAutomationMessage({
          template: String(
            simpleConfig.openingDmText ||
              'Hey @{{username}}! 👋 Thanks so much for your interest. Tap below to get the link ✨',
          ),
          username: contact.username,
          displayName: contact.display_name,
          keyword: ((trigger.keywords as string[]) ?? [])[0] ?? '',
        })
        const openingBtnTitle =
          String(simpleConfig.openingDmButtonText || 'Send me the link')
            .trim()
            .slice(0, 20) || 'Send me the link'

        replyBody = openingBuilt.text
        fallbackText = openingBuilt.text
        replyButton = {
          type: 'postback',
          title: openingBtnTitle,
          payload: `SF_OPEN:${automationId}`,
        }
      } else {
        const built = buildAutomationMessage({
          template: String(simpleConfig.privateReplyText ?? ''),
          username: contact.username,
          displayName: contact.display_name,
          trackedUrl,
          keyword: ((trigger.keywords as string[]) ?? [])[0] ?? '',
          linkStyle,
          linkButtonText,
        })

        replyBody = built.text
        fallbackText = built.fallbackText
        replyButton = built.button

        // Optional AI reply
        if (simpleConfig.useAiReply) {
          const [{ data: aiSettings }, { data: aiKnowledge }] = await Promise.all([
            admin
              .from('ai_settings')
              .select('*')
              .eq('workspace_id', evt.workspace_id)
              .maybeSingle(),
            admin
              .from('ai_knowledge')
              .select('title, category, content')
              .eq('workspace_id', evt.workspace_id)
              .eq('is_active', true),
          ])

          if (aiSettings?.enabled) {
            const provider = createAiProvider()
            const aiRes = await provider.generateReply({
              userMessage: incomingText || 'Hello',
              tone: aiSettings.tone ?? 'friendly',
              systemInstructions: aiSettings.system_instructions ?? '',
              fallbackMessage:
                replyBody ||
                aiSettings.fallback_message ||
                'Thanks for reaching out!',
              knowledgeEntries: aiKnowledge ?? [],
              conversationHistory: [],
              model: aiSettings.model,
            })
            const aiBuilt = buildAutomationMessage({
              template: aiRes.replyText,
              username: contact.username,
              displayName: contact.display_name,
              trackedUrl,
              keyword: ((trigger.keywords as string[]) ?? [])[0] ?? '',
              linkStyle,
              linkButtonText,
            })
            replyBody = aiBuilt.text
            fallbackText = aiBuilt.fallbackText
            replyButton = aiBuilt.button
            actionsTaken.push({
              type: 'ai_response',
              provider: aiRes.provider,
              usedFallback: aiRes.usedFallback,
            })
          }
        }
      }

      if (!replyBody) {
        replyBody = 'Thanks for reaching out!'
      }

      // Execute Send Private Reply / Send DM (enforcing per-user 100-DM hard limit)
      const apiMode =
        igAccount?.account_type === 'UNIFIED_BUSINESS' ? 'unified' : 'instagram_login'

      if (!accessToken || !igAccount?.ig_user_id) {
        throw new Error(
          evt.event_type === 'comment_created'
            ? 'Missing encrypted Instagram token for live reply'
            : 'Missing encrypted Instagram token for live DM',
        )
      }

      const quota = await reserveDmQuota(admin, evt.workspace_id)
      if (!quota.allowed) {
        throw new Error(
          `DM_HARD_LIMIT_REACHED: Hard limit of ${quota.dmLimit} DMs reached (${quota.dmsSent}/${quota.dmLimit} used). Self-host on GitHub to remove this limit.`,
        )
      }

      let sendResult: {
        deliveryMode: 'button' | 'quick_reply' | 'text' | 'text_fallback'
      }

      try {
        if (evt.event_type === 'comment_created' && commentId) {
          sendResult = await sendPrivateCommentReply({
            accessToken,
            igUserId: igAccount.ig_user_id,
            commentId,
            text: replyBody,
            button: replyButton,
            fallbackText,
            mode: apiMode,
          })

          const publicReply = pickRandomPublicReply({
            enabled:
              simpleConfig.publicCommentReplyEnabled !== undefined
                ? Boolean(simpleConfig.publicCommentReplyEnabled)
                : undefined,
            replies: Array.isArray(simpleConfig.publicCommentReplies)
              ? simpleConfig.publicCommentReplies.map(String)
              : undefined,
            legacyReply: simpleConfig.publicCommentReplyText
              ? String(simpleConfig.publicCommentReplyText)
              : undefined,
            username: contact.username,
            displayName: contact.display_name,
            keyword: ((trigger.keywords as string[]) ?? [])[0] ?? '',
          })
          if (publicReply) {
            await sendPublicCommentReply({
              accessToken,
              commentId,
              message: publicReply,
              mode: apiMode,
            })
            actionsTaken.push({ type: 'public_comment_reply', message: publicReply })
          }
          actionsTaken.push({
            type: 'private_reply',
            step: useOpeningDm ? 'opening_dm' : 'single_dm',
            body: sendResult.deliveryMode === 'text_fallback' ? fallbackText : replyBody,
            deliveryMode: sendResult.deliveryMode,
            ...(replyButton &&
            (sendResult.deliveryMode === 'button' ||
              sendResult.deliveryMode === 'quick_reply')
              ? { button: replyButton }
              : {}),
          })
        } else {
          sendResult = await sendDirectMessage({
            accessToken,
            igUserId: igAccount.ig_user_id,
            recipientIgsid: senderIgUserId,
            text: replyBody,
            button: replyButton,
            fallbackText,
            mode: apiMode,
          })
          actionsTaken.push({
            type: 'send_dm',
            step: useOpeningDm
              ? 'opening_dm'
              : isOpeningDmCompletion
                ? 'final_dm'
                : 'single_dm',
            body: sendResult.deliveryMode === 'text_fallback' ? fallbackText : replyBody,
            deliveryMode: sendResult.deliveryMode,
            ...(replyButton &&
            (sendResult.deliveryMode === 'button' ||
              sendResult.deliveryMode === 'quick_reply')
              ? { button: replyButton }
              : {}),
          })
        }
      } catch (sendErr) {
        await refundDmQuota(admin, quota.userId)
        throw sendErr
      }

      const loggedBody =
        sendResult.deliveryMode === 'text_fallback' ? fallbackText : replyBody

      const hasButtonMetadata =
        replyButton &&
        (sendResult.deliveryMode === 'button' ||
          sendResult.deliveryMode === 'quick_reply')

      // Log outbound message in conversation_messages
      if (conversation) {
        await admin.from('conversation_messages').insert({
          workspace_id: evt.workspace_id,
          conversation_id: conversation.id,
          direction: 'outbound',
          message_type:
            evt.event_type === 'comment_created' ? 'private_reply' : 'text',
          body: loggedBody,
          metadata: hasButtonMetadata ? { linkButton: replyButton } : {},
          automation_id: automationId,
          status: 'sent',
        })

        await admin
          .from('conversations')
          .update({
            last_message_preview: loggedBody.slice(0, 140),
            last_message_at: new Date().toISOString(),
          })
          .eq('id', conversation.id)
      }

      // Optional Contact Tagging
      const tagNames = Array.isArray(simpleConfig.tagNames)
        ? (simpleConfig.tagNames as string[]).filter(Boolean)
        : []
      for (const tagName of tagNames) {
        const { data: tagRow } = await admin
          .from('tags')
          .upsert(
            { workspace_id: evt.workspace_id, name: tagName.trim() },
            { onConflict: 'workspace_id,name' },
          )
          .select('id')
          .single()

        if (tagRow) {
          await admin
            .from('contact_tags')
            .upsert(
              {
                contact_id: contact.id,
                tag_id: tagRow.id,
                workspace_id: evt.workspace_id,
              },
              { onConflict: 'contact_id,tag_id' },
            )
          actionsTaken.push({ type: 'add_tag', tag: tagName })
        }
      }

      // Optional Lead Capture (runs on final DM delivery)
      if (simpleConfig.captureLead && !useOpeningDm) {
        const emailMatch = incomingText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)
        await admin.from('leads').insert({
          workspace_id: evt.workspace_id,
          contact_id: contact.id,
          automation_id: automationId,
          email: emailMatch ? emailMatch[0] : contact.email,
          full_name: contact.display_name ?? contact.username,
          metadata: { trigger: evt.event_type, text: incomingText },
        })
        actionsTaken.push({ type: 'capture_lead' })
      }

      if (!contact.source_automation_id) {
        await admin
          .from('contacts')
          .update({ source_automation_id: automationId })
          .eq('id', contact.id)
      }

      await admin.from('automation_executions').insert({
        workspace_id: evt.workspace_id,
        automation_id: automationId,
        automation_version_id: automation.published_version_id
          ? String(automation.published_version_id)
          : null,
        webhook_event_id: evt.id,
        instagram_account_id: evt.instagram_account_id,
        contact_id: contact.id,
        trigger_type: String(trigger.trigger_type),
        external_target_id: externalTargetId,
        status: 'succeeded',
        actions_taken: actionsTaken,
        duration_ms: Date.now() - startedAt,
      })

      await admin
        .from('automations')
        .update({
          stats_executions: Number(automation.stats_executions ?? 0) + 1,
          stats_success: Number(automation.stats_success ?? 0) + 1,
        })
        .eq('id', automationId)

      executionResults.push({ automationId, status: 'succeeded' })
    } catch (execErr) {
      const msg = execErr instanceof Error ? execErr.message : 'Execution error'
      await admin.from('automation_executions').insert({
        workspace_id: evt.workspace_id,
        automation_id: automationId,
        webhook_event_id: evt.id,
        instagram_account_id: evt.instagram_account_id,
        contact_id: contact.id,
        trigger_type: String(trigger.trigger_type),
        external_target_id: externalTargetId,
        status: 'failed',
        error_code: 'EXECUTION_FAILED',
        error_message: msg,
        duration_ms: Date.now() - startedAt,
      })

      await admin
        .from('automations')
        .update({
          stats_executions: Number(automation.stats_executions ?? 0) + 1,
          stats_failures: Number(automation.stats_failures ?? 0) + 1,
        })
        .eq('id', automationId)

      await admin.from('notifications').insert({
        workspace_id: evt.workspace_id,
        type: 'automation_failed',
        title: `Automation "${String(automation.name)}" failed`,
        message: msg,
      })

      executionResults.push({ automationId, status: 'failed', error: msg })
    }
  }

  await admin
    .from('webhook_events')
    .update({
      status: 'processed',
      payload: {},
      normalized_event: {},
      processed_at: new Date().toISOString(),
    })
    .eq('id', evt.id)

  // Periodically prune expired webhook_events (>14d) & oauth_states without extra cron infra
  if (Math.random() < 0.04) {
    const prunePromise = admin.rpc('prune_old_webhook_events', {
      p_retention_days: 14,
    })
    const edgeRuntime = (globalThis as unknown as {
      EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void }
    }).EdgeRuntime
    if (edgeRuntime?.waitUntil) {
      edgeRuntime.waitUntil(prunePromise)
    } else {
      await prunePromise
    }
  }

  return { processed: true, results: executionResults }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const admin = getSupabaseAdmin()
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const internalKey = req.headers.get('x-internal-executor-key')
    const isInternal = Boolean(serviceKey && internalKey === serviceKey)

    const body = (await req.json()) as Record<string, unknown>

    if (!isInternal) {
      const { userId } = await requireAuthenticatedUser(req)
      const workspaceId = String(body.workspaceId ?? '')
      if (!workspaceId) {
        return errorResponse('workspaceId is required', 400)
      }
      await requireWorkspaceRole(admin, workspaceId, userId, [
        'owner',
        'admin',
        'editor',
      ])
    }

    if (body.webhookEventId) {
      const result = await processWebhookEvent(admin, String(body.webhookEventId))
      return jsonResponse(result)
    }

    if (body.processPending) {
      const { data: pending } = await admin
        .from('webhook_events')
        .select('id')
        .eq('status', 'pending')
        .order('received_at', { ascending: true })
        .limit(20)

      const results = []
      for (const row of pending ?? []) {
        results.push(await processWebhookEvent(admin, row.id))
      }
      return jsonResponse({ processedCount: results.length, results })
    }

    return errorResponse('Provide webhookEventId or processPending=true', 400)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Executor error'
    return errorResponse(message, 400)
  }
})
