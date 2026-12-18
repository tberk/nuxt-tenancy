import { describe, expect, it, vi } from 'vitest'
import { pageScanner } from '../../src/rules/pages'

const file = '/virtual/shared.vue'
const original = '<script setup>defineRouteRules({ swr: 12 })</script>'

describe('scanning page rules', () => {
  it('restores rules by full route when multiple pages share a file', () => {
    const report = vi.fn()
    const scan = pageScanner({ vfs: { [file]: '<template>Shared</template>' } }, report)
    const pages = ['en', 'de'].map(lang => ({
      path: '/' + lang,
      children: [{ file, path: 'start', rules: { redirect: '/' + lang } }],
    }))
    scan(pages, false)
    scan(structuredClone(pages), true)
    expect(report).not.toHaveBeenCalled()
    const edit = structuredClone(pages)
    edit[0]!.children[0]!.rules.redirect = '/other'
    scan(edit, true)
    expect(report).toHaveBeenCalledOnce()
    expect(edit).toEqual(pages)
  })

  it.each([
    ['missing file', {}],
    ['incomplete script', { [file]: '<script setup>defineRouteRules({' }],
    ['invalid syntax', { [file]: '<script setup>defineRouteRules({</script>' }],
  ] as const)('rejects a %s at build time and recovers on a live edit', (_, vfs) => {
    const report = vi.fn()
    const nuxt = { vfs: { [file]: original } as Record<string, string> }
    const scan = pageScanner(nuxt, report)
    const page = { path: '/shared', file, rules: { swr: 12 } }
    scan([page], false)
    nuxt.vfs = vfs
    const edit = { ...page, rules: { swr: 100 } }
    expect(scan([edit], true).get(page.path)).toBe('unverified')
    expect(edit.rules).toEqual(page.rules)
    expect(report).toHaveBeenCalledWith(expect.stringContaining(file))
    expect(() => scan([edit], false)).toThrow('[nuxt-tenancy] Cannot verify page rules in ' + file)
    nuxt.vfs = { [file]: original }
    expect(scan([page], true).get(page.path)).toBe('any')
  })
})
