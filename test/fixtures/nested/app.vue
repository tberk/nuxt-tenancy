<script setup lang="ts">
const summary = ref('')
if (import.meta.server) {
  const event = useRequestEvent()!
  const { tenant, tenancy, service } = event.context
  const request = useRequestFetch()
  const { data } = await useFetch('/api/tenant?ssr=1')
  const other = await request('/api/tenant?ssr=1')
  const skipped = await request('/api/skip?ssr=1')
  const plain = await $fetch('/api/skip?ssr=1')
  summary.value = JSON.stringify({
    owners: [tenant.id, data.value.id, other.id],
    independent: data.value.snapshot !== other.snapshot,
    services: new Set([service.id, data.value.service, other.service]).size,
    forwarded: [data.value.cookieOK, data.value.authOK, other.cookieOK, other.authOK],
    skipped: [skipped.state, skipped.id, skipped.service],
    plain: [plain.cookieOK, plain.authOK, plain.hostHeader],
    intact: tenant === event.context.tenant && tenancy === event.context.tenancy && service === event.context.service && !event.context.visitor,
  })
}
</script>

<template>
  <p>{{ summary }}</p>
</template>
