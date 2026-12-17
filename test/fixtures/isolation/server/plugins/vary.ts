function merge(existing: string | null, names: string[]) {
  const fields = (existing ?? '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean)
  return fields.includes('*') ? '*' : [...new Set([...fields, ...names])].join(', ')
}

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('beforeResponse', (event) => {
    const names = event.context.publicVary
    if (names)
      event.node.res.setHeader('vary', merge(event.node.res.getHeader('vary'), names))
  })
  nitro.hooks.hook('response', (res, event) => {
    const names = event.context.publicVary
    if (names)
      res.headers.set('vary', merge(res.headers.get('vary'), names))
  })
})
