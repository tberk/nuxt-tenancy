<script setup lang="ts">
import { getRouteScopes } from '../../../src/runtime/app/scope'

const route = useRoute()
const marked = useState('marked')
const render = useState('render', () => Math.random().toString(36).slice(2))
const tenant = useTenant()
const scopes = computed(() => Object.fromEntries(getRouteScopes(route).map(({ source, scope }) => [source, scope])))
const paths = ['/zone/inherited', '/zone/module', '/zone/open', '/zone/named', '/zone/updated', '/inline-cache', '/exact']

const mounted = ref(false)
onMounted(() => {
  mounted.value = true
})
</script>

<template>
  <div :data-render="render">
    <p id="result">
      {{ route.path }}|{{ scopes.rule || 'any' }}|{{ tenant?.id || 'apex' }}|{{ marked === route.path }}
    </p>
    <NuxtLink
      v-for="path in paths"
      :key="path"
      :to="path"
      :data-rules="mounted ? JSON.stringify(getRouteRules({ path })) : undefined"
      no-prefetch
    >
      {{ path }}
    </NuxtLink>
    <NuxtPage />
  </div>
</template>
