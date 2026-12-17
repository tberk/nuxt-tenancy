export default defineEventHandler(event => ({
  instance: useRuntimeConfig(event).instance,
  id: getTenant(event)?.id ?? null,
}))
