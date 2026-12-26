export function createRequestId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()

  // 舊版瀏覽器沒有 randomUUID()，改以 getRandomValues() 產生 UUID v4
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}
