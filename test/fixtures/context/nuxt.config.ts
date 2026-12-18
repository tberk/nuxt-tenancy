import { timed } from '../../cache-rule'
import NuxtTenancy from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    NuxtTenancy,
  ],
  routeRules: {
    '/prerendered': { prerender: true },
    '/spa': { ssr: false },
    '/api/swr': timed(60),
    '/api/apex-only': { tenancy: 'apex' },
  },
  compatibilityDate: 'latest',
  tenancy: {
    rootDomains: ['localhost', 'example.com'],
    reservedSubdomains: ['app'],
    ignorePaths: ['/api/ignored'],
    unknownHost: 'continue',
  },
})
