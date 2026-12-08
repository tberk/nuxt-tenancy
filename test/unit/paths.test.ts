import { describe, expect, it } from 'vitest'
import { isIgnoredPath } from '../../src/runtime/shared'

describe('isIgnoredPath', () => {
  const ignorePaths = ['/healthz', '/api/status/']

  it.each([
    '/healthz',
    '/healthz/',
    '/healthz/live',
    '/healthz?verbose=1',
    '/healthz#top',
    '/api/status',
    '/api/status/db',
  ])('ignores %j', (path) => {
    expect(isIgnoredPath(path, ignorePaths)).toBe(true)
  })

  it.each([
    '/',
    '/healthzz',
    '/health',
    '/api',
    '/api/statuses',
    '/x/healthz',
    '/?next=/healthz',
  ])('does not ignore %j', (path) => {
    expect(isIgnoredPath(path, ignorePaths)).toBe(false)
  })

  it('ignores nothing when the list is empty', () => {
    expect(isIgnoredPath('/healthz', [])).toBe(false)
  })

  it('treats "/" as every path', () => {
    expect(isIgnoredPath('/anything', ['/'])).toBe(true)
  })
})
