<script setup lang="ts">
import { useRequiredTenant } from '#imports'

const tenant = useRequiredTenant()
</script>

<template>
  <p>{{ tenant.id }}</p>
</template>
