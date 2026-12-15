// Whether the server records this request for the Requests view of the
// DevTools tab: a recorded request carries a function for the app to report
// the scopes of its page to. Only `nuxt dev` with DevTools v4 records. The
// name is matched by its end, so that this file does not hold the whole of
// it: the production suite searches the build for it.
export default defineEventHandler(event => ({
  recorded: Object.getOwnPropertyNames(event.context).some(name => name.endsWith('DevtoolsReport')),
}))
