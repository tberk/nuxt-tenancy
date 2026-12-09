<script setup lang="ts">
const tenant = useTenant()
const render = useState('render', () => Math.random().toString(36).slice(2))
</script>

<template>
  <div>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="render">
      {{ render }}
    </p>
  </div>
</template>
