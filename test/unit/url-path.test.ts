import { describe, expect, it } from 'vitest'
import { appUrl } from '../../src/runtime/server/url-path'

describe('app-relative URLs', () => {
  const origin = 'https://acme.test:8443'

  it.each(['/', '/app', '/app/', '/region/app', '/region/app/'])('adds the fixed base %s to the route', (base) => {
    const prefix = origin + base.replace(/\/$/, '')
    expect(appUrl(origin, base, '/')).toBe(prefix + '/')
    expect(appUrl(origin, base, '/café/a b?item=a%2Fb&item=2#top')).toBe(prefix + '/caf%C3%A9/a%20b?item=a%2Fb&item=2#top')
    expect(appUrl(origin, base, '/?next=//other.test')).toBe(prefix + '/?next=//other.test')
  })

  it.each([
    '', 'relative', 'https://other.test', '//other.test', '///evil', '/\\evil', '/a\\b',
    '/a\r\nLocation: x', '/\tevil', '/%00', '/%0a', '/a?x=%0d', '/a#%5c',
    '/.', '/..', '/../outside', '/a/../b', '/a/.. ', '/%2e. ', '/%2E.', '/.%2e/', '/a/%2e%2e/b',
    '/%2Fother.test', '/..%2fother', '/%5cevil', '/%252e%252e/escape', '/%252fhost',
    '/%25%32%65%2e/', '/bad%escape',
  ])('refuses unsafe routes and bases %j', (path) => {
    expect(appUrl(origin, '/', path)).toBeNull()
    expect(appUrl(origin, '/app/', path)).toBeNull()
    expect(appUrl(origin, path, '/')).toBeNull()
  })
})
