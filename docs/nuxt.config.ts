import { readFileSync } from 'node:fs'

// The module's own version, shown next to the logo.
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }

export default defineNuxtConfig({
  extends: ['docus'],
  site: {
    name: 'Nuxt Tenancy',
    url: 'https://nuxt-tenancy.tberk.com',
  },
  appConfig: {
    moduleVersion: version,
  },
  // The site is static: no server for the AI assistant or the MCP endpoint.
  docus: {
    assistant: { enabled: false },
  },
  mcp: {
    enabled: false,
  },
})
