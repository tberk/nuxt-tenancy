import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    NuxtTenancy,
  ],
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    tenants: [{ id: 'acme', public: { name: 'Acme Corp' } }, 'globex'],
  },
})
