import { describe, expect, it } from 'vitest'
import { extractEdgeFunctionError } from '@/lib/edgeFunctionError'

describe('Edge Function Error Extraction', () => {
  it('extracts JSON error string from Response context', async () => {
    const fakeError = {
      message: 'Edge Function returned a non-2xx status code',
      context: new Response(
        JSON.stringify({
          error: 'META_INSTAGRAM_APP_ID or META_INSTAGRAM_APP_SECRET is not configured',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
    }

    const msg = await extractEdgeFunctionError(fakeError)
    expect(msg).toBe(
      'META_INSTAGRAM_APP_ID or META_INSTAGRAM_APP_SECRET is not configured',
    )
  })

  it('falls back to Error.message when no response context exists', async () => {
    const msg = await extractEdgeFunctionError(new Error('Network timeout'))
    expect(msg).toBe('Network timeout')
  })
})
