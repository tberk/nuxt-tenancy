import { randomUUID } from 'node:crypto'
import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  extends: ['./base'],
  modules: [NuxtTenancy],
  compatibilityDate: 'latest',
  hooks: {
    'nitro:config'(config) {
      // A server file reload alone keeps this value.
      config.runtimeConfig!.instance = randomUUID()
    },
  },
  tenancy: {
    rootDomains: ['localhost'],
    unknownHost: 'continue',
  },
})
