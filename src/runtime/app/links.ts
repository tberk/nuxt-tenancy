import type { VNode } from 'vue'

// Vue's shape flags, which are not exported by `vue`.
const ELEMENT = 1
const COMPONENT = 2 | 4
const ARRAY_CHILDREN = 16
const SUSPENSE = 128

/**
 * Gives every element below a vnode the `href` that the app rendered for it.
 *
 * A prerendered page is one file for every tenant in the path, so its links
 * are the app's own, such as `/pricing`. The browser renders them below the
 * tenant's prefix, as `/acme/pricing`, but hydration keeps the attributes of
 * the server's HTML, and Vue only writes an attribute again when its value
 * changes. Writing what the app rendered after hydration makes the links of
 * the page the same as those of a page that the server rendered for the
 * tenant. Links that the app writes itself, such as `<a href="/pricing">`,
 * render the same in the browser and stay as they are.
 */
export function syncLinks(vnode: VNode | null | undefined): void {
  if (!vnode)
    return
  const flags = vnode.shapeFlag
  if (flags & COMPONENT) {
    syncLinks(vnode.component?.subTree)
    return
  }
  if (flags & SUSPENSE) {
    syncLinks(vnode.suspense?.activeBranch)
    return
  }
  if (flags & ELEMENT) {
    const href = vnode.props?.href
    const el = vnode.el as Element | null
    if (typeof href === 'string' && el?.nodeType === 1 && el.getAttribute('href') !== href)
      el.setAttribute('href', href)
  }
  // Elements, fragments and teleports.
  if (flags & ARRAY_CHILDREN) {
    for (const child of vnode.children as VNode[])
      syncLinks(child)
  }
}
