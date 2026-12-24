<template>
  <section>
    <UContainer class="pb-10">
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
      <div class="cards">
        <slot name="cards" />
      </div>
      <div class="links">
        <slot name="links" />
      </div>
    </UContainer>
  </section>
</template>

<style scoped>
.description {
  max-width: 680px;
  margin-top: 14px;
  color: var(--mute);
  font-size: 17px;
  line-height: 1.6;
}

.cards {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 20px;
  margin-top: 36px;
}

.links {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
  gap: 30px 36px;
  margin-top: 52px;
}
</style>
