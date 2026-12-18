import { defineEventHandler } from 'nuxt/server'

export default defineEventHandler(async (event) => {
  try {
    await tenantFetch(event, 'https://example.com/api')
    return { error: null }
  }
  catch (error) {
    return { error: (error as Error).message }
  }
})
