import { errorResponse } from '../_shared/cors.ts'
import { sha256Hex } from '../_shared/crypto.ts'
import { getSupabaseAdmin } from '../_shared/supabaseAdmin.ts'

Deno.serve(async (req) => {
  const url = new URL(req.url)
  const code = url.searchParams.get('code')?.trim()
  if (!code) {
    return errorResponse('Missing tracked link code', 400)
  }

  try {
    const admin = getSupabaseAdmin()
    const referer = req.headers.get('referer')
    const ua = req.headers.get('user-agent') ?? ''
    const uaHash = ua ? await sha256Hex(ua) : null

    const { data: destinationUrl, error } = await admin.rpc(
      'increment_tracked_link_click',
      {
        p_short_code: code,
        p_referer: referer,
        p_user_agent_hash: uaHash,
      },
    )

    if (error || !destinationUrl || typeof destinationUrl !== 'string') {
      return errorResponse('Tracked link not found or inactive', 404)
    }

    if (!/^https?:\/\//i.test(destinationUrl)) {
      return errorResponse('Invalid destination URL', 400)
    }

    return new Response(null, {
      status: 302,
      headers: {
        Location: destinationUrl,
        'Cache-Control': 'no-store',
      },
    })
  } catch (err) {
    console.error('Tracked link redirect error:', err)
    return errorResponse('Redirect failed', 500)
  }
})
