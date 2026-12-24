<script setup lang="ts">
const { color = 'primary' } = defineProps<{
  to: string
  color?: 'primary' | 'ghost' | 'ink'
  icon?: string
  trailingIcon?: string
}>()
</script>

<template>
  <NuxtLink
    :to="to"
    class="landing-button"
    :class="color"
  >
    <UIcon
      v-if="icon"
      :name="icon"
      class="size-4.5 shrink-0"
    />
    <slot mdc-unwrap="p" />
    <UIcon
      v-if="trailingIcon"
      :name="trailingIcon"
      class="size-4.5 shrink-0"
    />
  </NuxtLink>
</template>

<style scoped>
.landing-button {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-height: 48px;
  padding: 0 20px;
  border-radius: 12px;
  font-size: 17px;
  font-weight: 600;
  transition: transform 0.2s;
}

.landing-button:hover {
  transform: translateY(-2px);
}

.primary {
  background: #00dc82;
  color: #04261a;
}

.ghost {
  background: var(--ghost);
  color: var(--ink);
}

.ink {
  background: var(--ink);
  color: var(--paper);
}

@media (prefers-reduced-motion: reduce) {
  .landing-button {
    transition: none;
  }
}
</style>
