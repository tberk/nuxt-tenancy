<script setup lang="ts">
const tenant = useTenant()
const scheme = useRequestURL({ xForwardedProto: true }).protocol
const render = useState('render', () => Math.random().toString(36).slice(2))
</script>

<template>
  <div>
    <p id="scheme">
      {{ scheme }}
    </p>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="render">
      {{ render }}
    </p>
  </div>
</template>
