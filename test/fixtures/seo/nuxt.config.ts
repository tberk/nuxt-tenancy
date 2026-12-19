import NuxtTenancy from '../../../src/module'
import admission from './admission'
import { first, mode } from './settings'

const trust = mode === 'forwarded'
const configured = mode !== 'forwarded'

export default defineNuxtConfig({
  modules: [
    ...first ? ['nuxt-site-config', NuxtTenancy] : [NuxtTenancy, 'nuxt-site-config'],
    admission,
  ],
  app: { baseURL: '/app/' },
  site: {
    url: configured ? 'https://directory.test' : '',
    name: 'Build',
    description: 'Public directory',
    env: configured ? 'staging' : 'production',
  },
  runtimeConfig: { site: { name: 'Directory' } },
  routeRules: {
    '/cached': { cache: { maxAge: 120, swr: false } },
    '/spa': { ssr: false },
    '/shared': { prerender: configured },
  },
  experimental: { payloadExtraction: true },
  compatibilityDate: 'latest',
  vite: { server: { allowedHosts: ['outside.test'] } },
  tenancy: {
    rootDomains: ['localhost', 'example.test'],
    reservedSubdomains: ['admin'],
    trustForwardedHost: trust,
    trustForwardedProto: trust,
    ignorePaths: ['/api/control', '/api/skip'],
    ...mode === 'off' && { siteConfig: false },
  },
})
