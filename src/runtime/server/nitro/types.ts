import type { RequestEvent } from 'nuxt/server'
import type { Protocol } from '../../shared/host'
import type { TenantStorage } from '../types'

/** Both pinned unstorage versions can delete the item's metadata too. */
export interface NitroStorage extends Omit<TenantStorage, 'getMeta'> {
  getMeta: (key: string) => Record<string, unknown> | Promise<Record<string, unknown>>
  removeItem: (key: string, options?: { removeMeta: boolean }) => Promise<void>
}

/** The options of Nitro's `defineCachedFunction()` that are used here. */
export interface NitroCachedFunctionOptions {
  getKey?(...args: unknown[]): string | Promise<string>
  [key: string]: unknown
}

/** The part of a route rule's cache options that is read here. */
export interface NitroCacheRule {
  varies?: readonly string[]
}

/** Request and storage APIs that differ between Nitro v2 and v3. */
export interface NitroRuntime {
  /** Return the route relative to the app base for the current builder. */
  appPath: (pathname: string, base: string) => string
  /** Read the method without constructing a URL from a malformed Host. */
  requestMethod: (event: RequestEvent) => string
  /** Whether the router dispatches HEAD to a GET handler. */
  headUsesGet: boolean
  /** Whether Nuxt dispatched this request to render another request's error. */
  isRenderingError: (event: RequestEvent) => boolean
  /** Interpret the effective SSR flag as Nuxt's renderer does. */
  isSpaRule: (ssr: unknown) => boolean
  /** Does a server handler take this request before Nuxt's renderer? */
  isServerRoute: (event: RequestEvent) => boolean
  /** The cache options Nitro itself reads for this request's route rules. */
  cacheRule: (event: RequestEvent) => NitroCacheRule | undefined
  /** Make Nitro ask `getKey` for the cache key of this request's rule. */
  setCacheKey: (event: RequestEvent, cache: NitroCacheRule, getKey: (event: { context: object }) => string) => void
  /** Stage a public variant before application middleware can return a Response. */
  stageVary?: (event: RequestEvent) => void
  /** Preserve no-store when route headers are applied after middleware. */
  markNoStore: (event: Pick<RequestEvent, 'context'>) => void
  /** Protect a redirect to this verified URL from a later route header. */
  protectPrimaryRedirect?: (event: Pick<RequestEvent, 'context'>, url: string) => void
  /** A fresh dispatch context and its receiving side, before app middleware. */
  fetch: (path: string, init: RequestInit, context: Record<symbol, object>, origin: { scheme: Protocol, authority: string }) => Promise<Response>
  carrier: (event: RequestEvent) => object | undefined
  setRequestHeader: (event: RequestEvent, name: string, value: string | null) => void
  useStorage: (base?: string) => NitroStorage
  defineCachedFunction: <T, A extends unknown[]>(fn: (...args: A) => T | Promise<T>, options?: NitroCachedFunctionOptions) => (...args: A) => Promise<T>
}
