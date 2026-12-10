<script setup lang="ts">
const mark = useState('mark', () => 'none')
const tenant = useTenant()
const tenancy = useTenancy()
</script>

<template>
  <div>
    <p id="page">
      guarded
    </p>
    <p id="tenant">
      {{ tenant?.id ?? 'none' }}
    </p>
    <p id="state">
      {{ tenancy?.state ?? 'unresolved' }}
    </p>
    <p id="mark">
      {{ mark }}
    </p>
  </div>
</template>
