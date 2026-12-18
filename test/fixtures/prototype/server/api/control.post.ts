import { counts, emptyCounts, gate, owners, trace } from '../state'

export default defineEventHandler((event) => {
  const { action } = getQuery(event)
  if (action === 'reset') {
    trace.length = 0
    owners.delete('localhost')
    owners.set('shop.localhost', 'acme')
    Object.assign(counts, emptyCounts)
  }
  if (action === 'instance')
    return useRuntimeConfig(event).prototypeInstance
  if (action === 'trace')
    return trace.splice(0)
  if (action === 'admit') {
    owners.set('localhost', 'acme')
    owners.set('shop.localhost', 'globex')
  }
  if (action === 'deny') {
    owners.delete('localhost')
    owners.delete('shop.localhost')
  }
  if (action === 'move')
    owners.set('shop.localhost', 'globex')
  if (action === 'hold-hook' || action === 'fail-hook')
    gate.hook = action === 'hold-hook' ? 'hold' : 'fail'
  if (action === 'hold' && !gate.release)
    gate.holdNext = true
  if (action === 'release' || action === 'reset') {
    gate.hook = undefined
    gate.holdNext = false
    gate.release?.()
    gate.release = undefined
  }
  return { ...counts, pending: !!gate.release }
})
