export default defineNuxtPlugin((app) => {
  const router = useRouter()
  const tenant = useTenant()
  const tenancy = useTenancy()
  Object.assign(window, {
    readers: () => [router.currentRoute.value.path, tenant.value?.id ?? null, tenancy.value?.state ?? null],
    navigate: async (path: string) => {
      try {
        await router.push(path)
      }
      catch (error) {
        if (!(error instanceof Error && error.message === 'Navigation failed'))
          throw error
      }
    },
  })
  addRouteMiddleware((to, from) => {
    if (to.path === '/excluded' && (useTenant().value || useTenancy().value))
      throw new Error('Excluded middleware saw a tenant')
    if (to.path === '/account/billing' && !useError().value && !useTenant().value)
      throw new Error('Billing middleware ran without a tenant')
    if (to.query.guard) {
      document.body.dataset.guard = useTenant().value?.id ?? 'empty'
      if (to.query.guard === 'back')
        return from.fullPath
      if (to.query.guard === 'abort')
        return false
      if (to.query.guard === 'throw')
        throw new Error('Navigation failed')
      if (to.query.guard === 'hold')
        return new Promise<void>(resolve => Object.assign(window, { release: resolve }))
    }
  }, { global: true })
  app.hook('tenancy:resolved', (state) => {
    const frozen = [state, state.tenancy, state.tenant, state.tenant?.public].every(Object.isFrozen)
    document.body.dataset.resolutions = (document.body.dataset.resolutions ?? '') + (frozen ? state.tenancy.state : 'mutable')
  })
  app.hook('page:loading:start', () => {
    document.body.dataset.waiting = 'yes'
  })
})
