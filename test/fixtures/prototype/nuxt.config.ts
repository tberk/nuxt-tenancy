import { timed } from '../../cache-rule'
import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [NuxtTenancy],
  app: { baseURL: '/app/' },
  routeRules: {
    '/cached': timed(60),
    '/scoped': { tenancy: 'tenant', ...timed(60) },
    '/api/apex': { tenancy: 'apex', headers: { 'cache-control': 'public, max-age=60' } },
    '/api/cached': { cache: { maxAge: 60, swr: false } },
    '/api/scoped': { tenancy: 'tenant', cache: { maxAge: 60, swr: false } },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost'],
    reservedSubdomains: ['admin'],
    ignorePaths: ['/api/control'],
  },
})
