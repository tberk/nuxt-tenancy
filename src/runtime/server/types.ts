import type { RequestEventContext } from 'nuxt/server'

/** Any server event: the `nuxt/server` event, or an h3 event on Nitro v2. */
export interface TenancyEvent {
  context: RequestEventContext
}

export type TenantUrlOptions = {
  /** Use the admitted request's root, scheme and port where applicable. */
  event?: TenancyEvent
  /** Choose a configured root for a relative primary. */
  rootDomain?: string
  /** App-relative path including any query and fragment. Defaults to '/'. */
  path?: string
}

/** A storage value, as Nitro's storage keeps it. */
export type TenantStorageValue = null | string | number | boolean | object

/**
 * Storage bound to one tenant. Use relative item keys and optional subtree
 * prefixes for listing and clearing.
 */
export interface TenantStorage<T extends TenantStorageValue = TenantStorageValue> {
  hasItem: (key: string) => Promise<boolean>
  getItem: <U extends T = T>(key: string) => Promise<U | null>
  setItem: <U extends T = T>(key: string, value: U, options?: { ttl?: number, [key: string]: unknown }) => Promise<void>
  removeItem: (key: string) => Promise<void>
  getKeys: (base?: string) => Promise<string[]>
  clear: (base?: string) => Promise<void>
  getMeta: (key: string) => Promise<Record<string, unknown>>
}

/** Options of a tenant cached function: those of Nitro's `defineCachedFunction()`. */
export interface TenantCachedFunctionOptions<A extends unknown[]> {
  /** Fixed storage base for this cache. @default '/cache' */
  base?: string
  /** Fixed, unique cache name. If omitted, Nitro chooses a builder-specific default. */
  name?: string
  /** The group of its cache keys. @default 'nitro/functions' */
  group?: string
  /** How long a value is fresh, in seconds. @default 1 */
  maxAge?: number
  /** Serve a stale value while a new one is made. @default true */
  swr?: boolean
  /** How long a stale value may be served, in seconds. */
  staleMaxAge?: number
  /**
   * A key within the tenant. The module encodes the result as a single
   * segment after the tenant ID, even for an async key. Defaults to a
   * hash of the arguments, without the event when it is the first.
   */
  getKey?: (...args: A) => string | Promise<string>
  shouldBypassCache?: (...args: A) => boolean | Promise<boolean>
  shouldInvalidateCache?: (...args: A) => boolean | Promise<boolean>
  [key: string]: unknown
}

export interface TenantFetchOptions {
  /** Copy the caller's cookie and authorization unless explicitly supplied. */
  forwardHeaders?: boolean
  headers?: HeadersInit
}
