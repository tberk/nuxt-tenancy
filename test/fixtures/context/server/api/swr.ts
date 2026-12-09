// A cached route, to check the headers that reach a cached answer.
export default defineEventHandler(event => ({ tenant: getTenant(event)?.id ?? null }))
