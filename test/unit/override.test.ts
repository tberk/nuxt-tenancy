import { describe, expect, it } from 'vitest'
import { deserializeOverride, getReturnPath, isOverrideEnabled, parseOverride, serializeOverride, TenancyConfigError } from '../../src/runtime/shared'

describe('isOverrideEnabled', () => {
  it('is on in development by default', () => {
    expect(isOverrideEnabled(undefined, true)).toBe(true)
    expect(isOverrideEnabled(true, true)).toBe(true)
  })

  it('is off when the option turns it off', () => {
    expect(isOverrideEnabled(false, true)).toBe(false)
  })

  it('is never on in a production build', () => {
    expect(isOverrideEnabled(undefined, false)).toBe(false)
    expect(isOverrideEnabled(true, false)).toBe(false)
  })

  it.each(['yes', 1, null, {}])('rejects %j', (value) => {
    expect(() => isOverrideEnabled(value, true)).toThrow(TenancyConfigError)
    expect(() => isOverrideEnabled(value, true)).toThrow(/"devOverride" must be true or false/)
  })
})

describe('parseOverride', () => {
  it('takes a host, normalised and without its port', () => {
    expect(parseOverride({ host: 'Acme.Example.com.:3000' })).toEqual({ host: 'acme.example.com' })
  })

  it.each([
    ['nothing', {}, /valid "host"/],
    ['a host with a path', { host: 'acme.io/admin' }, /valid "host"/],
    ['a host with credentials', { host: 'user@acme.io' }, /valid "host"/],
    ['a URL', { host: 'https://acme.io' }, /valid "host"/],
    ['a list of hosts', { host: 'acme.io,evil.com' }, /valid "host"/],
    ['a repeated query parameter', { host: ['acme.io', 'evil.com'] }, /valid "host"/],
    ['a tenant header', { header: 'acme' }, /Remove "header".*"host"/],
    ['both', { host: 'acme.test', header: 'globex' }, /Remove "header"/],
  ])('rejects %s', (_, input, message) => {
    const result = parseOverride(input)
    expect(typeof result).toBe('string')
    expect(result).toMatch(message)
  })
})

describe('the override cookie', () => {
  it('round-trips', () => {
    for (const override of [{ host: 'acme.io' }, { host: 'example.com' }]) {
      const value = serializeOverride(override)
      expect(deserializeOverride(value)).toEqual(override)
    }
  })

  it.each([
    ['a missing cookie', undefined],
    ['an empty cookie', ''],
    ['a legacy override', 'host=acme.io&header=globex'],
    ['repeated hosts', 'host=acme.io&host=globex.test'],
    ['no known field', 'tenant=acme'],
    ['a host that is not one', 'host=acme.io%2Fadmin'],
    ['a header value that is not a tenant id', 'header=a%20b'],
  ])('carries no override with %s', (_, value) => {
    expect(deserializeOverride(value)).toBeNull()
  })

  it('drops a value it does not know', () => {
    expect(deserializeOverride('host=acme.io&tenant=globex')).toEqual({ host: 'acme.io' })
  })
})

describe('getReturnPath', () => {
  it('keeps the redirect inside the fixed app base after URL normalization', () => {
    expect(getReturnPath('/app/settings?tab=team#top', '/app/')).toBe('/app/settings?tab=team#top')
    for (const to of ['/other', '/application', '/app/../other', '/app/%2E%2E/other', '/app/..\\other'])
      expect(getReturnPath(to, '/app/')).toBeNull()
  })

  it.each(['/', '/dashboard', '/acme/settings?tab=billing#plan'])('takes %j', (path) => {
    expect(getReturnPath(path)).toBe(path)
  })

  it.each([
    ['another origin', 'https://evil.com/'],
    ['a protocol-relative URL', '//evil.com'],
    ['a double slash after removing a parent segment', '/..//evil.com'],
    ['a double slash after removing a dot segment', '/.//evil.com'],
    ['a double slash after removing an encoded dot', '/%2e//evil.com'],
    ['a backslash after the slash', '/\\evil.com'],
    ['a tab that browsers drop', '/\t/evil.com'],
    ['a line break', '/\n/evil.com'],
    ['a relative path', 'dashboard'],
    ['a value that is not a string', ['/a', '/b']],
  ])('refuses %s', (_, value) => {
    expect(getReturnPath(value)).toBeNull()
  })
})
