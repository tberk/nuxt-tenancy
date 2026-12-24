<script setup lang="ts">
// Overrides the Docus header logo: the mark, the name and the module's version.
const { moduleVersion } = useAppConfig()
</script>

<template>
  <span class="flex items-center gap-2.5">
    <AppLogoMark class="size-7.5 shrink-0" />
    <span class="wordmark text-highlighted"><span class="text-muted">Nuxt</span> Tenancy</span>
    <span
      v-if="moduleVersion"
      class="hidden min-[480px]:inline rounded-full bg-elevated px-2 py-1 font-mono text-xs/none text-muted"
    >v{{ moduleVersion }}</span>
  </span>
</template>

<style scoped>
.wordmark {
  font-family: 'Figtree', sans-serif;
  font-size: 1.25rem;
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.02em;
  white-space: nowrap;
}
</style>
