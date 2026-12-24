<!-- The closing section: the example app and, in the default slot, the install line. -->
<script setup lang="ts">
defineProps<{ to: string, image: string, alt: string }>()

const hills = [
  { seed: 0.6, base: 130, amplitude: 60, color: '--close-1', seconds: 150 },
  { seed: 3.1, base: 190, amplitude: 46, color: '--close-2', seconds: 110 },
  { seed: 4.6, base: 240, amplitude: 26, color: '--close', seconds: 80 },
]
</script>

<template>
  <section class="closing">
    <LandingHills
      :hills="hills"
      class="top-0"
    />
    <UContainer class="example">
      <div>
        <h2 class="landing-heading">
          <slot
            name="title"
            mdc-unwrap="p"
          />
        </h2>
        <p class="description">
          <slot
            name="description"
            mdc-unwrap="p"
          />
        </p>
        <div class="links">
          <slot
            name="links"
            mdc-unwrap="p"
          />
        </div>
      </div>
      <NuxtLink
        :to="to"
        class="image"
      >
        <img
          :src="image"
          :alt="alt"
          width="1200"
          height="600"
          loading="lazy"
        >
      </NuxtLink>
    </UContainer>
    <UContainer class="relative pb-12">
      <slot />
    </UContainer>
  </section>
</template>

<style scoped>
.closing {
  position: relative;
  padding-top: 170px;
  background: linear-gradient(transparent 558px, var(--close) 558px);
}

.example {
  position: relative;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(440px, 100%), 1fr));
  align-items: center;
  gap: 36px 64px;
  padding-block: 110px 64px;
  font-size: 17px;
  line-height: 1.6;
}

.description {
  margin-top: 16px;
  color: var(--mute);
}

.description :deep(a),
.links :deep(a:not(.landing-button)) {
  border: 0;
  color: var(--ink);
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.description :deep(a:hover),
.links :deep(a:not(.landing-button):hover) {
  color: var(--accent);
}

.links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 24px;
  margin-top: 26px;
}

.image {
  display: block;
  overflow: hidden;
  border-radius: 22px;
}

.image img {
  display: block;
  width: 100%;
  height: auto;
  transition: transform 0.6s cubic-bezier(0.2, 0.8, 0.3, 1);
}

.dark .image img {
  filter: brightness(0.92);
}

.image:hover img {
  transform: scale(1.025);
}

@media (prefers-reduced-motion: reduce) {
  .image img {
    transition: none;
  }
}
</style>
