export async function extractEdgeFunctionError(
  error: unknown,
  fallback = 'Request failed',
): Promise<string> {
  if (typeof error === 'object' && error !== null && 'context' in error) {
    const ctx = (error as { context?: unknown }).context
    if (ctx instanceof Response) {
      try {
        const clone = ctx.clone()
        const json = (await clone.json()) as { error?: unknown; message?: unknown }
        if (typeof json.error === 'string' && json.error.trim()) {
          return json.error
        }
        if (typeof json.message === 'string' && json.message.trim()) {
          return json.message
        }
      } catch {
        try {
          const text = await ctx.text()
          if (text.trim()) return text.slice(0, 200)
        } catch {
          // ignore body read errors
        }
      }
    }
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message
  }
  return fallback
}
