<script setup lang="ts">
import { setupProbe } from '../probe'

const owner = setupProbe('only')
</script>

<template>
  <p id="page">
    only|{{ owner }}
  </p>
</template>
