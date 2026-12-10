const TEXT_ENCODER = new TextEncoder()
const TEXT_DECODER = new TextDecoder()

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!)
  }
  return btoa(binary)
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase()
  const bytes = new Uint8Array(clean.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

async function importAesKey(rawSecret: string): Promise<CryptoKey> {
  const trimmed = rawSecret.trim()
  let keyMaterial: Uint8Array

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    keyMaterial = hexToBytes(trimmed)
  } else {
    try {
      const decoded = base64ToBytes(trimmed)
      if (decoded.length === 32) {
        keyMaterial = decoded
      } else {
        const digest = await crypto.subtle.digest('SHA-256', TEXT_ENCODER.encode(trimmed))
        keyMaterial = new Uint8Array(digest)
      }
    } catch {
      const digest = await crypto.subtle.digest('SHA-256', TEXT_ENCODER.encode(trimmed))
      keyMaterial = new Uint8Array(digest)
    }
  }

  return crypto.subtle.importKey(
    'raw',
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function encryptSecret(
  plaintext: string,
  encryptionSecret: string,
): Promise<string> {
  const key = await importAesKey(encryptionSecret)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    TEXT_ENCODER.encode(plaintext),
  )
  return `v1:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(ciphertext))}`
}

export async function decryptSecret(
  payload: string,
  encryptionSecret: string,
): Promise<string> {
  const parts = payload.split(':')
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted secret format')
  }
  const iv = base64ToBytes(parts[1]!)
  const ciphertext = base64ToBytes(parts[2]!)
  const key = await importAesKey(encryptionSecret)
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext,
  )
  return TEXT_DECODER.decode(plaintext)
}

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a[i]! ^ b[i]!
  }
  return diff === 0
}

export async function verifyMetaWebhookSignature(
  rawBody: Uint8Array,
  signatureHeader: string | null,
  appSecret: string,
): Promise<boolean> {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false
  }
  const providedHex = signatureHeader.slice('sha256='.length).trim()
  if (!/^[0-9a-fA-F]{64}$/.test(providedHex)) {
    return false
  }

  const key = await crypto.subtle.importKey(
    'raw',
    TEXT_ENCODER.encode(appSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const expectedBuffer = await crypto.subtle.sign('HMAC', key, rawBody)
  const expectedBytes = new Uint8Array(expectedBuffer)
  const providedBytes = hexToBytes(providedHex)
  return timingSafeEqual(expectedBytes, providedBytes)
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', TEXT_ENCODER.encode(input))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}
