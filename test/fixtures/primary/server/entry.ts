import { defineEventHandler } from 'nuxt/server'
import { partition } from './partition'
import { ResolverFailure } from './tenancy'

// Admission can fail before the application ever runs its policy.
export default defineEventHandler(async (event) => {
  try {
    return await partition(event)
  }
  catch (error) {
    if (!(error instanceof ResolverFailure))
      throw error
    return new Response('Resolution failed', { status: 503, headers: { 'cache-control': 'no-store' } })
  }
})
