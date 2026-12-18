// Check segments before WHATWG parsing can erase traversal, including
// percent-encoded dots. A query value may legitimately contain a slash.
function safeRoute(route: string): boolean {
  if (typeof route !== 'string' || !route.startsWith('/') || route.startsWith('//') || route.endsWith(' '))
    return false
  try {
    const decoded = decodeURIComponent(route)
    if (/[\\\p{Cc}]/u.test(decoded))
      return false
    const pathname = route.split(/[?#]/, 1)[0]!
    return pathname.split('/').every((part) => {
      const segment = decodeURIComponent(part)
      return segment !== '.' && segment !== '..' && !segment.includes('/') && !/%[a-f\d]{2}/i.test(segment)
    })
  }
  catch {
    return false
  }
}

/** Both inputs are paths. Only the caller's validated origin can supply authority. */
export function appUrl(origin: string, base: string, path: string): string | null {
  if (!safeRoute(base) || /[?#]/.test(base) || !safeRoute(path))
    return null
  const prefix = base.replace(/\/$/, '')
  const url = URL.parse(prefix + path, origin)
  return url && url.origin === origin && url.pathname.startsWith(prefix + '/') ? url.href : null
}
