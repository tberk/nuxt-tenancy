import type { RequestEvent } from 'nuxt/server'

/** The part of a Nitro storage (unstorage) that is typed here. */
export interface NitroStorage {
  getItem: (key: string) => Promise<unknown>
  setItem(key: string, value: unknown): Promise<void>
}

/** The options of Nitro's `defineCachedFunction()` that are used here. */
export interface NitroCachedFunctionOptions {
  getKey?(...args: unknown[]): string | Promise<string>
  [key: string]: unknown
}

/** Request and storage APIs that differ between Nitro v2 and v3. */
export interface NitroRuntime {
  /** Return the route relative to the app base for the current builder. */
  appPath: (pathname: string, base: string) => string
  /** Read the method without constructing a URL from a malformed Host. */
  requestMethod: (event: RequestEvent) => string
  /** Whether Nuxt dispatched this request to render another request's error. */
  isRenderingError: (event: RequestEvent) => boolean
  /** Interpret the effective SSR flag as Nuxt's renderer does. */
  isSpaRule: (ssr: unknown) => boolean
  /** Does a server handler take this request before Nuxt's renderer? */
  isServerRoute: (event: RequestEvent) => boolean
  /** Preserve no-store when route headers are applied after middleware. */
  markNoStore?: (event: RequestEvent) => void
  fetch: (path: string, init: RequestInit) => Promise<Response>
  setRequestHeader: (event: RequestEvent, name: string, value: string | null) => void
  useStorage: (base?: string) => NitroStorage
  defineCachedFunction: <T, A extends unknown[]>(fn: (...args: A) => T | Promise<T>, options?: NitroCachedFunctionOptions) => (...args: A) => Promise<T>
}
