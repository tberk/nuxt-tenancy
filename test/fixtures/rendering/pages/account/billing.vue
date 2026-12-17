<script setup lang="ts">
import { setupProbe } from '../../probe'

const owner = setupProbe('billing')
</script>

<template>
  <p id="page">
    billing|{{ owner }}
  </p>
</template>
