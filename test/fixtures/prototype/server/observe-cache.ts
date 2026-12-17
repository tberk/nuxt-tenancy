import { cacheStorage } from '#prototype/cache'
import { trace } from './state'

// Observe the real cache without changing the route key or storage driver.
export default () => {
  const storage = cacheStorage()
  for (const method of ['getItem', 'setItem', 'removeItem', 'get', 'set']) {
    const original = storage[method]
    if (!original)
      continue
    storage[method] = (...args: unknown[]) => {
      const remove = method === 'removeItem' || (method === 'set' && args[1] === null)
      trace.push(remove ? 'remove' : method.startsWith('get') ? 'read' : 'write')
      return original.apply(storage, args)
    }
  }
}
