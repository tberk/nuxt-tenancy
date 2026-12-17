import { counts, emptyCounts, gate, owners } from '../state'

export default defineEventHandler((event) => {
  const { action } = getQuery(event)
  if (action === 'reset') {
    owners.set('shop.localhost', 'acme')
    Object.assign(counts, emptyCounts)
  }
  if (action === 'move')
    owners.set('shop.localhost', 'globex')
  if (action === 'hold' && !gate.release)
    gate.holdNext = true
  if (action === 'release' || action === 'reset') {
    gate.holdNext = false
    gate.release?.()
    gate.release = undefined
  }
  return { ...counts, pending: !!gate.release }
})
