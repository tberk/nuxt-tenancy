export default defineEventHandler(event => ({
  id: getTenant(event)?.id ?? null,
  task: getTenant()?.id ?? null,
  host: getRequestHeader(event, 'host'),
  proto: getRequestHeader(event, 'x-forwarded-proto'),
  cookie: getRequestHeader(event, 'cookie') ?? null,
  authorization: getRequestHeader(event, 'authorization') ?? null,
  base: useRuntimeConfig(event).app.baseURL,
}))
