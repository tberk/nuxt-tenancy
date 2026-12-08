import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler(async (event) => {
  try {
    await tenantFetch(event, 'https://example.com/api' as '/')
    return { error: null }
  }
  catch (error) {
    return { error: (error as Error).message }
  }
})
