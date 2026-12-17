import { fileURLToPath } from 'node:url'
import { expect } from 'vitest'
import { fetchWithHost } from 'nuxt-tenancy/test-utils/e2e'

export const fixture = fileURLToPath(new URL('./fixtures/prototype', import.meta.url))

export async function control(action = 'counts') {
  const res = await fetchWithHost(`/app/api/control?action=${action}`, 'localhost', { method: 'POST' })
  expect(res.status).toBe(200)
  return JSON.parse(res.body)
}
