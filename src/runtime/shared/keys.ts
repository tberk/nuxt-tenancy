// A key segment that every storage driver keeps as it is: lowercase, so
// drivers on case-insensitive file systems cannot fold two into one, and
// without `:`, `/`, `\`, `?` or a leading dot, which storage keys split on,
// cut off or treat as a path.
const SAFE_SEGMENT_RE = /^[a-z0-9][a-z0-9._-]{0,99}$/

/**
 * A tenant id or host as one segment of a storage or cache key. Safe values
 * stay readable. Use `~` followed by UTF-8 hex for other Unicode strings.
 */
export function toKeySegment(value: string): string {
  if (SAFE_SEGMENT_RE.test(value) && !value.includes('..'))
    return value
  // TextEncoder replaces lone surrogates with U+FFFD. Preserve their exact
  // UTF-16 code units in a separate namespace, leaving all Unicode IDs intact.
  if (!value.isWellFormed()) {
    let units = '~~'
    for (let i = 0; i < value.length; i++)
      units += value.charCodeAt(i).toString(16).padStart(4, '0')
    return units
  }
  let hex = '~'
  for (const byte of new TextEncoder().encode(value))
    hex += byte.toString(16).padStart(2, '0')
  return hex
}
