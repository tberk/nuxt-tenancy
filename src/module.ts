import { defineNuxtModule } from '@nuxt/kit'

/**
 * Options for `nuxt-tenancy`, set under the `tenancy` key in `nuxt.config`.
 *
 * Empty for now: host handling and resolvers arrive in the next roadmap step.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface ModuleOptions {}

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: 'nuxt-tenancy',
    configKey: 'tenancy',
    compatibility: {
      nuxt: '>=4.6.0',
    },
  },
  defaults: {},
  setup() {},
})
