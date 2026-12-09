<script setup lang="ts">
const tenant = useTenant()
const calls = useState<string[]>('hook-calls')
</script>

<template>
  <div>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="hook">
      {{ calls.join(',') }}
    </p>
    <NuxtPage />
  </div>
</template>
