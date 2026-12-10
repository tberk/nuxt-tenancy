<script setup lang="ts">
import { mistypedScope } from '../utils/scope'

definePageMeta({ tenancy: mistypedScope })
</script>

<template>
  <div>
    <p id="page">
      meta-variable
    </p>
  </div>
</template>
