export function displayName(value) {
  if (typeof value !== 'string') return ''
  return Array.from(value.replace(/[\p{Cc}\p{Cf}]/gu, '').trim())
    .slice(0, 16)
    .join('')
}

export const nameKey = (value) =>
  displayName(value).normalize('NFKC').replace(/\s+/gu, '').toLowerCase()
