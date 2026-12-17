<script setup lang="ts">
// Shown in `nuxt dev` while the development override resolves this browser's
// requests as another host: which host, from which one, and a way back.
const tenancy = useTenancy()
const route = useRoute()
const base = useRuntimeConfig().app.baseURL.replace(/\/+$/, '')

const clear = computed(() => `${base}/__tenancy/override?clear&to=${encodeURIComponent(base + route.fullPath)}`)
</script>

<template>
  <aside
    v-if="tenancy?.overridden"
    class="override"
  >
    Resolved as <code>{{ tenancy.host ?? 'a malformed host' }}</code>
    through the development override, on <code>{{ tenancy.overridden.host }}</code>.
    <a :href="clear">Clear the override</a>
  </aside>
</template>

<style>
.override {
  border: 1px solid #f59e0b;
  background: color-mix(in srgb, #f59e0b 12%, transparent);
  border-radius: 6px;
  padding: 0.5rem 0.75rem;
  margin-block: 1rem;
  overflow-wrap: anywhere;
}
</style>
