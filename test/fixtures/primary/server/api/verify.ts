export default defineEventHandler(async (event) => {
  const { extra, unrelated } = getQuery(event)
  const options = extra ? { path: '/catalog', rootDomain: 'localhost' } : { path: '/catalog' }
  const target = await getVerifiedPrimaryUrl(event, options)
  if (unrelated)
    return sendRedirect(event, '/elsewhere', 302)
  return { target }
})
