import { describe, expect, it } from 'vitest'

async function hmacSha256Hex(secret: string, body: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(body))
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('')
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a[i]! ^ b[i]!
  }
  return diff === 0
}

describe('Security Primitives (AES-GCM & Meta HMAC-SHA256)', () => {
  it('computes and verifies Meta X-Hub-Signature-256 consistently', async () => {
    const appSecret = 'test_meta_app_secret_123'
    const payload = JSON.stringify({
      object: 'instagram',
      entry: [{ id: '17841400000000000', changes: [{ field: 'comments', value: { text: 'GUIDE' } }] }],
    })
    const hex = await hmacSha256Hex(appSecret, payload)
    const expected = await hmacSha256Hex(appSecret, payload)
    const tampered = await hmacSha256Hex(appSecret, payload + ' ')

    const enc = new TextEncoder()
    expect(timingSafeEqual(enc.encode(hex), enc.encode(expected))).toBe(true)
    expect(timingSafeEqual(enc.encode(hex), enc.encode(tampered))).toBe(false)
  })

  it('encrypts and decrypts OAuth tokens using AES-256-GCM', async () => {
    const enc = new TextEncoder()
    const dec = new TextDecoder()
    const rawKey = crypto.getRandomValues(new Uint8Array(32))
    const key = await crypto.subtle.importKey(
      'raw',
      rawKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    )
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const token = 'IGQWRP_test_long_lived_token_sample'
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(token))
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher)
    expect(dec.decode(plain)).toBe(token)
  })
})
