import { addServerTemplate, defineNuxtModule, getNitroVersion } from '@nuxt/kit'

export default defineNuxtModule({
  setup(_, nuxt) {
    const v2 = getNitroVersion(nuxt) === 2
    if (nuxt.options.dev && v2)
      nuxt.options.nitro.devStorage = { cache: { driver: 'memory' } }

    // Only the fresh context crosses the dispatch boundary. No parent event.
    addServerTemplate({
      filename: '#prototype/transport',
      getContents: () => v2
        ? `import { useNitroApp } from 'nitropack/runtime'
           export const send = (path, init, context) => useNitroApp().localFetch(path, { ...init, context })
           export const carrier = event => event['~app'].node.req.__unenv__`
        : `export { serverFetch as send } from 'nitro'
           export const carrier = event => event.context`,
    })
  },
})
