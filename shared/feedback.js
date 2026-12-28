// oxlint-disable-next-line no-control-regex -- Reject ASCII controls in names and mail headers.
export const hasControlCharacter = (value) => /[\x00-\x1f\x7f]/.test(value)

// Plain mailboxes only. No display names, address lists or header separators.
export function validReply(email) {
  if (!email) return true
  if (email.length > 254 || /\s/.test(email) || hasControlCharacter(email)) return false
  const [local, domain, extra] = email.split('@')
  return (
    extra === undefined &&
    !!domain &&
    local.length <= 64 &&
    /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i.test(local) &&
    domain.includes('.') &&
    domain.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  )
}
export const containsInvite = (value) => /#r=|[0-9a-f]{96}/i.test(value)
