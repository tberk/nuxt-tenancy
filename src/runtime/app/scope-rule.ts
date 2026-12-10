import { defineNuxtRouteMiddleware } from '#app'

/**
 * The route middleware that the `appMiddleware` entries of a `tenancy` route
 * rule name. The entries are how the scope of a rule reaches the app, and
 * Nuxt needs a middleware behind each name. The check itself is made by the
 * global middleware, which reads the entries and runs before the app's own.
 */
export default defineNuxtRouteMiddleware(() => {})
