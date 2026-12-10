// Named by an `appMiddleware` route rule next to a `tenancy` rule.
export default defineNuxtRouteMiddleware(() => {
  useState('mark', () => 'none').value = 'marked'
})
