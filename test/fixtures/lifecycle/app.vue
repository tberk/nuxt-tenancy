<script setup lang="ts">
const summary = ref('')
if (import.meta.server) {
  const { context } = useRequestEvent()!
  const { tenant, tenancy } = context
  const other = tenant?.id === 'acme' ? 'globex' : 'acme'
  const request = useRequestFetch()
  const { data } = await useFetch('/api/snapshot')
  const child = await request('/api/snapshot', { headers: { host: `${other}.localhost` } })
  const skipped = await request('/api/skip/child')
  // Even an explicit shallow copy must be cleared on entry to the child.
  const copied = await request('/api/skip/child', { context: { tenant, tenancy } })
  summary.value = [
    tenant?.id, data.value?.id, child.id, skipped.tenant, skipped.tenancy, skipped.bound,
    copied.tenant, copied.tenancy, copied.bound,
    tenant === context.tenant && tenancy === context.tenancy,
  ].join('|')
}
</script>

<template>
  <p>{{ summary }}</p>
</template>
