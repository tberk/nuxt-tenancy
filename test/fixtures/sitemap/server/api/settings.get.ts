import { defineEventHandler, useRuntimeConfig } from 'nuxt/server'
import build from '#sitemap-virtual/static-config.mjs'

export default defineEventHandler(event => [
  build.cacheMaxAgeSeconds,
  useRuntimeConfig().sitemap.cacheMaxAgeSeconds,
  useRuntimeConfig(event).sitemap.cacheMaxAgeSeconds,
])
