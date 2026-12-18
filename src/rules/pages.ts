import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { babelParse, parse, walk } from '@vue/compiler-sfc'
import type { Nuxt, NuxtPage } from '@nuxt/schema'
import { TenancyConfigError } from '../runtime/shared'

type Statement = ReturnType<typeof babelParse>['program']['body'][number]
type Expression = Extract<Statement, { type: 'ExpressionStatement' }>['expression']

// Nuxt omits dynamic metadata from pages:resolved. Without this distinction
// an unknown scope would look public to the prerenderer, even for an SPA.
// Leave extraction and evaluation to Nuxt. Only check for missing values.
function missingMacros(nuxt: Pick<Nuxt, 'vfs'>, page: NuxtPage) {
  let meta = false
  let inline = false
  if (!page.file)
    return { meta, inline }
  const source = nuxt.vfs[page.file] ?? readFileSync(page.file, 'utf8')
  if (!/define(?:PageMeta|RouteRules)/.test(source))
    return { meta, inline }
  const sfc = page.file.endsWith('.vue') ? parse(source, { filename: page.file }) : null
  if (sfc?.errors.length)
    throw sfc.errors[0]
  const { script, scriptSetup } = sfc?.descriptor ?? { script: { content: source }, scriptSetup: null }
  for (const block of [script, scriptSetup]) {
    if (!block)
      continue
    const jsx = ('lang' in block && (block.lang === 'jsx' || block.lang === 'tsx')) || /\.[jt]sx$/.test(page.file)
    const ast = babelParse(block.content, {
      sourceType: 'module',
      plugins: jsx ? ['typescript', 'jsx', 'decorators-legacy'] : ['typescript', 'decorators-legacy'],
    })
    walk(ast, {
      enter(node: Expression) {
        if (node.type !== 'CallExpression' || node.callee.type !== 'Identifier')
          return
        if (node.callee.name === 'defineRouteRules' && !page.rules)
          inline = true
        if (node.callee.name !== 'definePageMeta' || page.meta?.tenancy !== undefined)
          return
        const arg = node.arguments[0]
        if (arg?.type !== 'ObjectExpression' || arg.properties.some(prop =>
          prop.type === 'SpreadElement' || prop.computed
          || (prop.key.type === 'Identifier' && prop.key.name === 'tenancy')
          || (prop.key.type === 'StringLiteral' && prop.key.value === 'tenancy')))
          meta = true
      },
    })
  }
  return { meta, inline }
}

function changedRule(next: Record<string, unknown> = {}, previous: Record<string, unknown> = {}) {
  return [...Object.keys(next), ...Object.keys(previous)].find(name =>
    name !== 'cache' && name !== 'swr' && !isDeepStrictEqual(next[name], previous[name]))
}

export function pageScanner(nuxt: Pick<Nuxt, 'vfs'>, report: (message: string) => void) {
  const accepted = new Map<string, NuxtPage['rules']>()
  return (pages: NuxtPage[], live: boolean) => {
    const scopes = new Map<string, unknown>()
    function collect(pages: NuxtPage[], parent = '', inherited: unknown = 'any') {
      for (const page of pages) {
        const path = page.path.startsWith('/') ? page.path : parent + '/' + page.path
        // A module can register the same component with different rules per path.
        const key = page.file ? `${page.file}\0${path}` : path
        const label = page.file ?? path
        let missing
        try {
          missing = missingMacros(nuxt, page)
        }
        catch (error) {
          const message = `Cannot verify page rules in ${label}. ${error instanceof Error ? error.message : String(error)}`
          if (!live)
            throw new TenancyConfigError(message)
          report(message)
          page.rules = accepted.get(key)
          missing = { meta: true, inline: false }
        }
        const rules = page.rules
        // Throwing in the dev watcher is an unhandled rejection. Restore the
        // last input before Nuxt folds a rejected edit into the rule table.
        if (live) {
          const changed = missing.inline ? 'rule' : changedRule({ ...rules }, { ...accepted.get(key) })
          if (changed) {
            report(`Rejected inline ${changed} in ${label}. Only cache and swr edits can restart automatically.`)
            page.rules = accepted.get(key)
          }
        }
        else {
          if (missing.inline || (rules && 'tenancy' in rules))
            throw new TenancyConfigError(`Inline tenancy or unextractable route rules in ${label}. Use routeRules in nuxt.config or definePageMeta instead.`)
          accepted.set(key, rules)
        }
        const scope = missing.meta ? 'unverified' : page.meta?.tenancy ?? inherited
        const aliases = Array.isArray(page.alias) ? page.alias : page.alias ? [page.alias] : []
        for (const value of [path, ...aliases]) {
          const full = value.startsWith('/') ? value : parent + '/' + value
          const route = full.replace(/\/+$/, '') || '/'
          scopes.set(route, scope)
          collect(page.children ?? [], route === '/' ? '' : route, scope)
        }
      }
    }
    collect(pages)
    return scopes
  }
}
