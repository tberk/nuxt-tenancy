<script setup lang="ts">
const event = useRequestEvent()
const { data } = await useAsyncData('probe', async () => event!.context.fill(new Headers(useRequestHeaders())))
if (import.meta.server) {
  if (useRoute().query.cookie)
    useResponseHeader('set-cookie').value = `fill=${useTenant().value!.id}; Path=/app/`
  useResponseHeader('x-fill').value = data.value
  useResponseHeader('vary').value = 'Accept'
  useResponseHeader('etag').value = '"same"'
  useResponseHeader('last-modified').value = 'Mon, 01 Jan 2024 00:00:00 GMT'
}
</script>

<template>
  <p>{{ data }}</p>
</template>
