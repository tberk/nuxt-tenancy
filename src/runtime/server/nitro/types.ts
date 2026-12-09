/** The part of a Nitro storage (unstorage) that is typed here. */
export interface NitroStorage {
  getItem: (key: string) => Promise<unknown>
  setItem(key: string, value: unknown): Promise<void>
  [key: string]: unknown
}

/** The options of Nitro's `defineCachedFunction()` that are used here. */
export interface NitroCachedFunctionOptions {
  getKey?(...args: unknown[]): string | Promise<string>
  [key: string]: unknown
}

/** Nitro's storage and cached functions, which v2 and v3 import from different places. */
export interface NitroRuntime {
  useStorage: (base?: string) => NitroStorage
  defineCachedFunction: <T, A extends unknown[]>(fn: (...args: A) => T | Promise<T>, options?: NitroCachedFunctionOptions) => (...args: A) => Promise<T>
}
