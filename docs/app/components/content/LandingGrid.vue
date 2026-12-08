<template>
  <div
    class="landing-grid"
    aria-hidden="true"
  />
</template>

<style scoped>
.landing-grid {
  position: absolute;
  inset: 0;
  z-index: -1;
  background-image:
    linear-gradient(to right, var(--ui-border) 1px, transparent 1px),
    linear-gradient(to bottom, var(--ui-border) 1px, transparent 1px);
  background-size: 3rem 3rem;
  mask-image: radial-gradient(ellipse 70% 60% at 70% 40%, black 20%, transparent 75%);
  opacity: 0.9;
  pointer-events: none;
}
</style>
