export const owners = new Map([
  ['acme.localhost', 'acme'],
  ['shop.localhost', 'acme'],
  ['globex.localhost', 'globex'],
])

export const emptyCounts = { lookups: 0, resolved: 0, unknown: 0, middleware: 0, handlers: 0, renders: 0 }
export const counts = { ...emptyCounts }
export const trace: string[] = []

// Only the next handler or hook waits. Other requests can finish.
export const gate: {
  holdNext: boolean
  hook?: 'hold' | 'fail'
  release?: () => void
} = { holdNext: false }
