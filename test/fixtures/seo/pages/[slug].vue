<script setup lang="ts">
const path = useRoute().path
const site = useSiteConfig()
const tenant = useTenant()
const canonical = withSiteUrl(path, { withBase: true })
const based = createSitePathResolver({ absolute: true, withBase: true })('/app' + path)
const summary = [tenant.value?.id ?? 'none', site.name, site.url, site.color, site.env, site.indexable, canonical.value, based.value].join('|')
if (path === '/cached') {
  await useAsyncData('metadata', async () => summary)
  if (import.meta.server)
    useResponseHeader('x-fill').value = useRequestEvent()!.context.initial.id
}
useHead({ title: site.name, link: [{ rel: 'canonical', href: canonical }] })
if (import.meta.server && path === '/nested') {
  const event = useRequestEvent()!
  const request = useRequestFetch()
  const skipped = await request('/api/skip')
  useResponseHeader('x-skipped').value = JSON.stringify(skipped)
  const child = await request('/api/target', { headers: { host: 'globex.localhost' } })
  useResponseHeader('x-child').value = JSON.stringify(child)
  useResponseHeader('x-parent').value = event.context.initial.id
}
onMounted(() => {
  document.body.dataset.summary = summary
})
</script>

<template>
  <div>
    <p id="summary">
      {{ summary }}
    </p>
    <NuxtLink
      id="next"
      no-prefetch
      to="/catalog"
    >Catalog</NuxtLink>
  </div>
</template>
