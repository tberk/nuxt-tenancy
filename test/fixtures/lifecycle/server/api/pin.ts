export default defineEventHandler(async (event) => {
  try {
    const response = await tenantFetch(event, '/api/snapshot')
    return response.json()
  }
  catch (error) {
    if (error instanceof TypeError)
      return { rejected: error.message }
    throw error
  }
})
