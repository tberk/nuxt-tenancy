// Nitro v2 only. The caller has already committed the response.
export default defineEventHandler(async (event) => {
  const { res } = event.node
  res.writeHead(200, { 'content-type': 'text/plain' })
  try {
    await getVerifiedPrimaryUrl(event, { path: 'relative' })
  }
  catch (error) {
    res.end(error instanceof Error ? error.message : 'Unexpected error')
    return
  }
  res.end('Unexpected success')
})
