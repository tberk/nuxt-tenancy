import { describe, expect, it } from 'vitest'
import { getHostPort, isValidLabel, normalizeHost } from '../../src/runtime/shared'

describe('normalizeHost', () => {
  it.each([
    ['example.com', 'example.com'],
    ['Example.COM', 'example.com'],
    ['  example.com  ', 'example.com'],
    ['example.com:3000', 'example.com'],
    ['example.com:0', 'example.com'],
    ['example.com:65535', 'example.com'],
    ['example.com.', 'example.com'],
    ['example.com.:8080', 'example.com'],
    ['ACME.Localhost:3000', 'acme.localhost'],
    ['localhost', 'localhost'],
    ['127.0.0.1:3000', '127.0.0.1'],
    ['xn--bcher-kva.example', 'xn--bcher-kva.example'],
    ['a-b.example.com', 'a-b.example.com'],
    ['[::1]', '[::1]'],
    ['[::1]:3000', '[::1]'],
    ['[2001:DB8::1]:443', '[2001:db8::1]'],
    [`${'a'.repeat(63)}.example.com`, `${'a'.repeat(63)}.example.com`],
    [`${`${'a'.repeat(63)}.`.repeat(3)}${'a'.repeat(61)}`, `${`${'a'.repeat(63)}.`.repeat(3)}${'a'.repeat(61)}`],
  ])('normalises %j to %j', (input, expected) => {
    expect(normalizeHost(input)).toBe(expected)
  })

  it.each([
    ['empty', ''],
    ['whitespace only', '   '],
    ['inner whitespace', 'exa mple.com'],
    ['a lone dot', '.'],
    ['a leading dot', '.example.com'],
    ['an empty label', 'example..com'],
    ['two trailing dots', 'example.com..'],
    ['a leading hyphen', '-acme.example.com'],
    ['a trailing hyphen', 'acme-.example.com'],
    ['an underscore', 'my_tenant.example.com'],
    ['a label over 63 characters', `${'a'.repeat(64)}.example.com`],
    ['a name over 253 characters', `${'a.'.repeat(127)}com`],
    ['a name of 254 characters', `${`${'a'.repeat(63)}.`.repeat(3)}${'a'.repeat(62)}`],
    ['non-ASCII', 'bücher.example'],
    ['a path', 'example.com/evil'],
    ['a query', 'example.com?x=1'],
    ['a fragment', 'example.com#x'],
    ['userinfo', 'user@example.com'],
    ['a scheme', 'http://example.com'],
    ['an empty port', 'example.com:'],
    ['a non-numeric port', 'example.com:http'],
    ['a port above 65535', 'example.com:65536'],
    ['two ports', 'example.com:80:80'],
    ['a list of hosts', 'a.example.com, b.example.com'],
    ['a port only', ':3000'],
    ['an unclosed IPv6 literal', '[::1'],
    ['an IPv6 literal with a port above 65535', '[::1]:65536'],
    ['an IPv6 literal with a non-numeric port', '[::1]:http'],
    ['garbage after an IPv6 literal', '[::1]x'],
    ['an empty IPv6 literal', '[]'],
    ['a bracketed hostname', '[example.com]'],
    ['a null byte', 'example.com\u0000'],
    ['CRLF injection', 'example.com\r\nX-Evil: 1'],
  ])('rejects %s', (_, input) => {
    expect(normalizeHost(input)).toBeNull()
  })

  it.each([null, undefined])('rejects %s', (input) => {
    expect(normalizeHost(input)).toBeNull()
  })

  it('rejects non-string input', () => {
    expect(normalizeHost(42 as unknown as string)).toBeNull()
  })
})

describe('isValidLabel', () => {
  it.each(['acme', 'a', 'a1', '1a', 'a-b', 'a'.repeat(63)])('accepts %j', (label) => {
    expect(isValidLabel(label)).toBe(true)
  })

  it.each(['', 'Acme', 'a.b', '-a', 'a-', 'a_b', 'a'.repeat(64)])('rejects %j', (label) => {
    expect(isValidLabel(label)).toBe(false)
  })
})

describe('getHostPort', () => {
  it.each([
    ['acme.localhost:3000', '3000'],
    ['acme.localhost', null],
    ['[::1]:8080', '8080'],
    ['[::1]', null],
    [' example.com:443 ', '443'],
  ])('reads the port of %j as %j', (host, port) => {
    expect(getHostPort(host)).toBe(port)
  })
})
