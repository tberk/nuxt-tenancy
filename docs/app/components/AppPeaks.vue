<!-- The logo's four peaks as scenery, for the social images. The first peak stands at the back. -->
<script setup lang="ts">
defineProps<{
  width: number
  height: number
  peaks: { color: 'blue' | 'green' | 'red' | 'amber', x: number, height: number, halfWidth: number }[]
}>()

const colors = {
  blue: ['#3b82f6', '#2563d6'],
  green: ['#00dc82', '#00b86b'],
  red: ['#f43f5e', '#cf2b49'],
  amber: ['#f59e0b', '#d18304'],
} as const
</script>

<template>
  <svg
    :viewBox="`0 0 ${width} ${height}`"
    :width="width"
    :height="height"
    aria-hidden="true"
  >
    <template
      v-for="peak in peaks"
      :key="peak.color"
    >
      <path
        :d="peakPaths(peak.x, height, peak.height, peak.halfWidth).outline"
        :fill="colors[peak.color][0]"
      />
      <path
        :d="peakPaths(peak.x, height, peak.height, peak.halfWidth).shade"
        :fill="colors[peak.color][1]"
      />
    </template>
  </svg>
</template>
