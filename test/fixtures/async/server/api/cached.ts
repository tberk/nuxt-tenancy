// Cached by a route rule. `render` differs on every run of the handler.
export default defineEventHandler(event => ({
  tenant: getTenant(event)?.id ?? null,
  render: Math.random().toString(36).slice(2),
}))
