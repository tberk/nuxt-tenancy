<script setup lang="ts">
// Themes the whole page, header and footer included. See app.css.
useHead({ bodyAttrs: { class: 'landing' } })

const hills = [
  { seed: 1.2, base: 205, amplitude: 78, color: '--hill-1', seconds: 170 },
  { seed: 3.9, base: 300, amplitude: 62, color: '--hill-2', seconds: 130 },
  { seed: 0.4, base: 385, amplitude: 46, color: '--hill-3', seconds: 95 },
  { seed: 5.1, base: 455, amplitude: 30, color: '--hill-4', seconds: 70 },
  { seed: 2.6, base: 515, amplitude: 16, color: '--ground', seconds: 50 },
]
</script>

<template>
  <section class="hero">
    <LandingStars />
    <LandingHills
      :hills="hills"
      class="bottom-0"
    />
    <UContainer class="content">
      <div class="release">
        <slot
          name="release"
          mdc-unwrap="p"
        />
      </div>
      <h1>
        <slot
          name="title"
          mdc-unwrap="p"
        />
      </h1>
      <p class="description">
        <slot
          name="description"
          mdc-unwrap="p"
        />
      </p>
      <div class="links">
        <slot name="links" />
      </div>
      <LandingFlow class="mt-14" />
    </UContainer>
  </section>
</template>

<style scoped>
/* The sky continues behind the sticky header. */
.hero {
  position: relative;
  margin-top: calc(var(--ui-header-height) * -1);
  padding-top: var(--ui-header-height);
  overflow: hidden;
  background: var(--sky);
}

.content {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-block: 44px 64px;
  font-size: 17px;
  line-height: 1.6;
  text-align: center;
}

.release :deep(a) {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  border: 0;
  color: var(--accent);
  font-size: 15px;
  font-weight: 600;
}

h1 {
  margin-top: 6px;
  font-size: clamp(2.375rem, 5.4vw, 4.625rem);
  font-weight: 700;
  line-height: 1.04;
  letter-spacing: -0.03em;
  text-wrap: balance;
}

.description {
  max-width: 760px;
  margin-top: 18px;
  color: var(--mute);
  font-size: 19px;
  text-wrap: balance;
}

.links {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 12px;
  margin-top: 26px;
}
</style>
