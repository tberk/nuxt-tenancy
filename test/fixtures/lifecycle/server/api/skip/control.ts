import { state } from '../../state'

export default defineEventHandler((event) => {
  const { action } = getQuery(event)
  if (action === 'reset')
    Object.assign(state, { owner: 'acme', lookups: 0, hooks: 0, hold: false })
  if (action === 'hold')
    state.hold = true
  if (action === 'move')
    state.owner = 'globex'
  if (action === 'release') {
    state.release?.()
    state.release = undefined
  }
  return { lookups: state.lookups, hooks: state.hooks, waiting: !!state.release }
})
