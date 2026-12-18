import { describe, expect, it } from 'vitest'
import { toKeySegment } from '../../src/runtime/shared'

describe('toKeySegment', () => {
  it.each(['acme', 'acme-corp', 'acme_2', 'acme.io', 'a.b'])('keeps %j', (value) => {
    expect(toKeySegment(value)).toBe(value)
  })

  it.each([
    ['Acme', '~41636d65'],
    ['a:b', '~613a62'],
    ['a/b', '~612f62'],
    ['..', '~2e2e'],
    ['a..b', '~612e2e62'],
    ['.env', '~2e656e76'],
    ['a?b', '~613f62'],
    ['ü', '~c3bc'],
    ['[::1]', '~5b3a3a315d'],
  ])('encodes %j', (value, encoded) => {
    expect(toKeySegment(value)).toBe(encoded)
  })

  it('never gives two values the same segment', () => {
    const values = ['acme', 'Acme', 'ACME', 'acme:', 'acme/', '~61636d65', 'a:b', 'a:b:', '[::1]', '[:1]', '\uD800', '\uDC00', '\uFFFD', '😀', '~eda080']
    expect(new Set(values.map(toKeySegment)).size).toBe(values.length)
  })
})
