import { describe, it, expect } from 'vitest'
import type { VNode } from 'vue'
import { syncLinks } from '../../src/runtime/app/links'

// Vue's shape flags.
const ELEMENT = 1
const STATEFUL_COMPONENT = 4
const ARRAY_CHILDREN = 16
const TELEPORT = 64
const SUSPENSE = 128

/** A stand-in for a hydrated element, with the attributes of the server's HTML. */
function element(attributes: Record<string, string> = {}) {
  return {
    nodeType: 1,
    attributes: { ...attributes },
    written: 0,
    getAttribute(name: string) {
      return this.attributes[name] ?? null
    },
    setAttribute(name: string, value: string) {
      this.written++
      this.attributes[name] = value
    },
  }
}

function vnode(fields: Record<string, unknown>): VNode {
  return fields as unknown as VNode
}

/** An element vnode, rendered with `href`, that hydrated an element whose `href` was `html`. */
function link(href: string | undefined, html: string | undefined, children?: VNode[]) {
  const el = element(html === undefined ? {} : { href: html })
  return {
    el,
    vnode: vnode({
      type: 'a',
      shapeFlag: ELEMENT | (children ? ARRAY_CHILDREN : 0),
      props: href === undefined ? null : { href },
      children: children ?? null,
      el,
    }),
  }
}

function component(subTree: VNode | null): VNode {
  return vnode({ type: {}, shapeFlag: STATEFUL_COMPONENT, component: { subTree } })
}

function fragment(children: VNode[]): VNode {
  return vnode({ type: Symbol('Fragment'), shapeFlag: ARRAY_CHILDREN, children })
}

describe('syncLinks', () => {
  it('writes the href that the app rendered', () => {
    const { vnode, el } = link('/acme/pricing', '/pricing')
    syncLinks(vnode)
    expect(el.attributes.href).toBe('/acme/pricing')
  })

  it('leaves links that rendered the same as they are', () => {
    const { vnode, el } = link('/pricing', '/pricing')
    syncLinks(vnode)
    expect(el.written).toBe(0)
  })

  it('leaves elements without an href as they are', () => {
    const { vnode, el } = link(undefined, '/pricing')
    syncLinks(vnode)
    expect(el.attributes).toEqual({ href: '/pricing' })
  })

  it('reaches links in components, fragments, teleports and suspense', () => {
    const links = Array.from({ length: 5 }, (_, i) => link(`/acme/${i}`, `/${i}`))
    const outer = link('/acme/outer', '/outer', [links[0]!.vnode, component(links[1]!.vnode)])
    const tree = component(fragment([
      outer.vnode,
      vnode({ type: {}, shapeFlag: SUSPENSE, suspense: { activeBranch: links[2]!.vnode } }),
      vnode({ type: {}, shapeFlag: TELEPORT | ARRAY_CHILDREN, children: [links[3]!.vnode] }),
      component(component(links[4]!.vnode)),
    ]))
    syncLinks(tree)
    expect(outer.el.attributes.href).toBe('/acme/outer')
    expect(links.map(({ el }) => el.attributes.href)).toEqual(['/acme/0', '/acme/1', '/acme/2', '/acme/3', '/acme/4'])
  })

  it('skips vnodes that hydrated no element', () => {
    expect(() => syncLinks(vnode({ type: 'a', shapeFlag: ELEMENT, props: { href: '/acme' }, el: null }))).not.toThrow()
    expect(() => syncLinks(component(null))).not.toThrow()
    expect(() => syncLinks(null)).not.toThrow()
  })
})
