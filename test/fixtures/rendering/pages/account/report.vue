<script setup lang="ts">
import { setupProbe } from '../../probe'

const owner = setupProbe('report')
const { data } = await useAsyncData('report', async () => 'report|' + owner)
</script>

<template>
  <p>{{ data }}</p>
</template>
