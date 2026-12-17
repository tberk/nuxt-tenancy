<script setup lang="ts">
import { setupProbe } from '../../probe'

const owner = setupProbe('spa')
</script>

<template>
  <p id="page">
    spa|{{ owner }}
  </p>
</template>
