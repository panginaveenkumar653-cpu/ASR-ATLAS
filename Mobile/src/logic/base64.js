const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export function toBase64(bytes) {
  const parts = []
  for (let i = 0; i < bytes.length; i += 3) {
    const group = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
    parts.push(
      LETTERS[group >> 18] + LETTERS[(group >> 12) & 63] +
      (i + 1 < bytes.length ? LETTERS[(group >> 6) & 63] : '=') +
      (i + 2 < bytes.length ? LETTERS[group & 63] : '='),
    )
  }
  return parts.join('')
}

export const toHex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
