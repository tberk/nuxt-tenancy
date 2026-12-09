// A key segment that every storage driver keeps as it is: lowercase, so
// drivers on case-insensitive file systems cannot fold two into one, and
// without `:`, `/`, `\`, `?` or a leading dot, which storage keys split on,
// cut off or treat as a path.
const SAFE_SEGMENT_RE = /^[a-z0-9][a-z0-9._-]{0,99}$/

/**
 * A tenant id or host as one segment of a storage or cache key. Safe values
 * are kept, so keys stay readable; any other value is written as `~` and its
 * UTF-8 bytes in hex. No safe value starts with `~`, so two different values
 * never give the same segment.
 */
export function toKeySegment(value: string): string {
  if (SAFE_SEGMENT_RE.test(value) && !value.includes('..'))
    return value
  let hex = '~'
  for (const byte of new TextEncoder().encode(value))
    hex += byte.toString(16).padStart(2, '0')
  return hex
}
