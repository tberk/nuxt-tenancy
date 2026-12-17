import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    NuxtTenancy,
  ],
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    tenants: [],
    resolvers: ['path', 'lookup'],
  },
})
