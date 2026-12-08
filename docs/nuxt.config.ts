export default defineNuxtConfig({
  extends: ['docus'],
  site: {
    name: 'nuxt-tenancy',
    url: 'https://nuxt-tenancy.tberk.com',
  },
  // The site is static: no server for the AI assistant or the MCP endpoint.
  docus: {
    assistant: { enabled: false },
  },
  mcp: {
    enabled: false,
  },
})
