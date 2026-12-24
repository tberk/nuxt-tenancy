<!-- Layers of hills that drift slowly, from the back to the front. -->
<script setup lang="ts">
defineProps<{
  hills: { seed: number, base: number, amplitude: number, color: string, seconds: number }[]
}>()
</script>

<template>
  <div
    class="hills"
    aria-hidden="true"
  >
    <svg
      v-for="hill in hills"
      :key="hill.color"
      viewBox="0 0 2880 560"
      preserveAspectRatio="none"
      :style="{ animationDuration: `${hill.seconds}s` }"
    >
      <path
        :d="hillPath(hill.seed, hill.base, hill.amplitude)"
        :fill="`var(${hill.color})`"
      />
    </svg>
  </div>
</template>

<style scoped>
.hills {
  position: absolute;
  inset-inline: 0;
  height: 560px;
  overflow: hidden;
}

svg {
  position: absolute;
  bottom: -1px;
  left: 0;
  width: max(200%, 2400px);
  max-width: none;
  height: 560px;
  animation: drift linear infinite;
}

@keyframes drift {
  to {
    transform: translateX(-50%);
  }
}

@media (prefers-reduced-motion: reduce) {
  svg {
    animation: none;
  }
}
</style>
