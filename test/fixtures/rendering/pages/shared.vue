<script setup lang="ts">
import { setupProbe } from '../probe'

const initial = setupProbe('shared')
const { data } = await useAsyncData('shared', async () => 'public|' + initial)
useHead({ title: 'Shared ' + initial })
</script>

<template>
  <div>
    <p id="initial">
      {{ data }}
    </p>
    <NuxtLink
      id="billing"
      no-prefetch
      to="/account/billing"
    >Billing</NuxtLink>
    <a href="/app/account/login/_payload.json">Wildcard payload</a>
    <a href="/app/account/spa">Shell</a>
    <a href="/app/account/spa/_payload.json">Inherited payload</a>
    <a href="/app/repeated">Public page</a>
    <a href="/app/app/repeated">Repeated base</a>
    <a href="/app/only">Rule</a>
    <a href="/app/only/_payload.json">Rule payload</a>
  </div>
</template>
