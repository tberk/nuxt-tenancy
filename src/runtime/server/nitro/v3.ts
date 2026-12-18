// Nitro v3. Its runtime is resolved by Nitro when the server is built, and is
// not a dependency of this package.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { serverFetch } from 'nitro'
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { defineCachedFunction } from 'nitro/cache'
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { useKV } from 'nitro/kv'
import { stripBase } from '../../shared/scope'
import { markNoStore } from './response-v3'
import type { NitroRuntime } from './types'

const runtime: NitroRuntime = {
  useStorage: useKV,
  defineCachedFunction,
  appPath: stripBase,
  markNoStore,
  requestMethod: event => event.req.method,
  isRenderingError: event => event.context.nuxt?.['~rendering-error'] === true,
  fetch: (path, init) => serverFetch(path, init, {}),
  setRequestHeader(event, name, value) {
    if (value === null)
      event.req.headers.delete(name)
    else
      event.req.headers.set(name, value)
  },
}

export default runtime
