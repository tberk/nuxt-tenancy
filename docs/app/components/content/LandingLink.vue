<!-- A feature with its own page: a linked title and a sentence. With `cover`, the link fills its card. -->
<script setup lang="ts">
defineProps<{ to: string, cover?: boolean }>()
</script>

<template>
  <div class="landing-link">
    <h3>
      <NuxtLink
        :to="to"
        :class="{ cover }"
      >
        <slot
          name="title"
          mdc-unwrap="p"
        />
        <UIcon
          name="i-lucide-arrow-right"
          class="arrow size-4 shrink-0"
        />
      </NuxtLink>
    </h3>
    <p>
      <slot
        name="description"
        mdc-unwrap="p"
      />
    </p>
  </div>
</template>

<style scoped>
h3 {
  font-size: 17px;
  font-weight: 600;
  line-height: 1.3;
}

a {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

p {
  margin-top: 4px;
  color: var(--mute);
  font-size: 16px;
  line-height: 1.6;
}

.arrow {
  color: var(--accent);
  transition: transform 0.25s;
}

a:hover .arrow {
  transform: translateX(4px);
}

h3:has(.cover) {
  font-size: 22px;
}

h3:has(.cover) + p {
  max-width: 54ch;
  margin-top: 6px;
  color: inherit;
  font-size: 17px;
}

.cover::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 22px;
}

.landing .cover:focus-visible {
  outline: none;
}

.cover:focus-visible::after {
  outline: 3px solid var(--accent);
  outline-offset: -3px;
}

@media (prefers-reduced-motion: reduce) {
  .arrow {
    transition: none;
  }
}
</style>
