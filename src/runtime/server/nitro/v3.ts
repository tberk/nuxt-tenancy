// Nitro v3. Its runtime is resolved by Nitro when the server is built, and is
// not a dependency of this package.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { defineCachedFunction } from 'nitro/cache'
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { useKV } from 'nitro/kv'
import type { NitroRuntime } from './types'

const runtime = { useStorage: useKV, defineCachedFunction } as unknown as NitroRuntime

export default runtime
