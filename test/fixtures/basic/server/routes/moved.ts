// A redirect, which the request helper of the tests does not follow.
export default defineEventHandler(event => sendRedirect(event, '/', 302))
