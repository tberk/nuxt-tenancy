// Nitro v2 (nitropack). Its runtime is resolved by Nitro when the server is
// built, and is not a dependency of this package.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { defineCachedFunction, useStorage } from 'nitropack/runtime'
import type { NitroRuntime } from './types'

const runtime = { useStorage, defineCachedFunction } as unknown as NitroRuntime

export default runtime
