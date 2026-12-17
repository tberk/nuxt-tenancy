<script setup lang="ts">
import { setupProbe } from '../../probe'

const owner = setupProbe('conflict')
</script>

<template>
  <p id="page">
    conflict|{{ owner }}
  </p>
</template>
