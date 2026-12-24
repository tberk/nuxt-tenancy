import { readFileSync } from 'node:fs'

// Label the preview until the module version catches up at release.
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }

export default defineNuxtConfig({
  extends: ['docus'],
  // Nuxt UI brings it too, but too late for the social images to find the fonts.
  modules: ['@nuxt/fonts'],
  site: {
    name: 'Nuxt Tenancy',
    url: 'https://nuxt-tenancy.tberk.com',
  },
  appConfig: {
    moduleVersion: version === '0.6.0' ? '0.7 preview' : version,
  },
  // The site is static: no server for the AI assistant or the MCP endpoint.
  docus: {
    assistant: { enabled: false },
  },
  // Global, so the social images can use them.
  fonts: {
    families: [
      { name: 'Figtree', weights: [400, 500, 600, 700], styles: ['normal'], global: true },
      { name: 'JetBrains Mono', weights: [400, 500, 600], styles: ['normal'], global: true },
    ],
  },
  mcp: {
    enabled: false,
  },
})
