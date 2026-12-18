export default defineNuxtPlugin((app) => {
  addRouteMiddleware((to) => {
    if (to.path === '/excluded' && (useTenant().value || useTenancy().value))
      throw new Error('Excluded middleware saw a tenant')
    if (to.path === '/account/billing' && !useError().value && !useTenant().value)
      throw new Error('Billing middleware ran without a tenant')
  }, { global: true })
  app.hook('tenancy:resolved', (state) => {
    const frozen = [state, state.tenancy, state.tenant, state.tenant?.public].every(Object.isFrozen)
    document.body.dataset.resolutions = (document.body.dataset.resolutions ?? '') + (frozen ? state.tenancy.state : 'mutable')
  })
  app.hook('page:loading:start', () => {
    document.body.dataset.waiting = 'yes'
  })
})
