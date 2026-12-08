<script setup lang="ts">
// Overrides the Docus header logo: the mark, the package name and its version.
const { moduleVersion } = useAppConfig()
</script>

<template>
  <span class="flex items-center gap-2.5">
    <AppLogoMark class="size-6 shrink-0" />
    <span class="font-mono text-[15px] font-semibold text-highlighted">
      <span class="text-muted">nuxt-</span>tenancy
    </span>
    <UBadge
      v-if="moduleVersion"
      :label="`v${moduleVersion}`"
      variant="subtle"
      size="sm"
      class="font-mono rounded-full"
    />
  </span>
</template>
