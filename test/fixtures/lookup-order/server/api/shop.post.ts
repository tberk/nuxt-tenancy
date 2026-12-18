import { shop } from '../tenancy'

export default defineEventHandler((event) => {
  const { action } = getQuery(event)
  if (action === 'move')
    shop.owner = 'globex'
  if (action === 'release')
    shop.gate.resolve(undefined)
  return shop.owner
})
