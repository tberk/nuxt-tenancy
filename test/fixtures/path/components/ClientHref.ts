import { defineComponent, h } from 'vue'

// A link that the browser renders with another href than the server, from a
// render function, which hydration does not patch. Only the links of a page
// below a prefix are written after hydration, so it shows when that happens.
export default defineComponent({
  render: () => h('a', { id: 'client-href', href: import.meta.client ? '/client' : '/server' }, 'Client'),
})
