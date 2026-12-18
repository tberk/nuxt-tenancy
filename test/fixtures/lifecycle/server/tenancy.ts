import { state } from './state'

export default defineTenantResolver(async ({ host, subdomain }) => {
  state.lookups++
  const id = host === 'shop.localhost' || host === 'shop.test' ? state.owner : subdomain
  if (state.hold) {
    state.hold = false
    await new Promise<void>((resolve) => {
      state.release = resolve
    })
  }
  if (id !== 'acme' && id !== 'globex')
    return null
  return { id, primary: { subdomain: id }, private: { nested: [id] }, public: { name: id } }
})
