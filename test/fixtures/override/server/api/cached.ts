// Cached for 60 seconds by a route rule. `rendered` counts the renders, so a
// test can tell a cache hit from a new entry.
let rendered = 0

export default defineEventHandler((event) => {
  rendered++
  return { tenant: getTenant(event)?.id ?? null, rendered }
})
