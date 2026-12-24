<!-- Setup steps to choose from. Each has its code in a slot: `step-1`, `step-2` and so on. -->
<script setup lang="ts">
defineProps<{
  steps: { title: string, description: string, results: { request: string, response: string }[] }[]
}>()

const selected = ref(0)
</script>

<template>
  <section>
    <UContainer class="pt-18 pb-24">
      <h2 class="landing-heading">
        <slot
          name="title"
          mdc-unwrap="p"
        />
      </h2>
      <div class="steps">
        <div
          class="choices"
          role="group"
          aria-label="Setup steps"
        >
          <button
            v-for="(step, i) in steps"
            :key="step.title"
            type="button"
            :aria-pressed="i === selected"
            @click="selected = i"
          >
            <span>
              <strong>{{ step.title }}</strong>
              <span class="description">{{ step.description }}</span>
            </span>
            <UIcon
              name="i-lucide-chevron-right"
              class="size-5 shrink-0"
            />
          </button>
        </div>
        <div class="panel">
          <div
            v-for="(step, i) in steps"
            :key="step.title"
            class="pane"
            :class="{ selected: i === selected }"
          >
            <slot :name="`step-${i + 1}`" />
            <dl>
              <div
                v-for="result in step.results"
                :key="result.request"
              >
                <dt>{{ result.request }}</dt>
                <dd>{{ result.response }}</dd>
              </div>
            </dl>
          </div>
        </div>
      </div>
    </UContainer>
  </section>
</template>

<style scoped>
.steps {
  display: grid;
  grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
  gap: 20px;
  margin-top: 36px;
  font-size: 17px;
  line-height: 1.6;
}

.choices {
  display: grid;
  gap: 10px;
}

.choices button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 22px 28px;
  border-radius: 22px;
  text-align: left;
  cursor: pointer;
  transition: background 0.25s;
}

.choices button:hover,
.choices button[aria-pressed='true'] {
  background: var(--soft);
}

.choices strong {
  display: block;
  font-size: 20px;
  font-weight: 700;
  line-height: 1.3;
}

.choices .description {
  display: block;
  margin-top: 6px;
  color: var(--mute);
}

.choices .iconify {
  color: var(--mute);
  transition: transform 0.25s, color 0.25s;
}

.choices button[aria-pressed='true'] .iconify {
  color: var(--accent);
  transform: translateX(4px);
}

/* The panes share one cell, so the panel keeps the height of the tallest. */
.panel {
  display: grid;
  padding: 28px 32px;
  border-radius: 22px;
  background: var(--soft);
}

.pane {
  display: flex;
  grid-area: 1 / 1;
  flex-direction: column;
  min-width: 0;
  visibility: hidden;
}

.pane.selected {
  visibility: visible;
  animation: show 0.35s ease-out;
}

/* The code block without its frame: a file name, a copy button and the code. */
.pane :deep(div:has(> pre)) {
  margin: 0;
}

.pane :deep(div:has(+ button + pre)) {
  padding: 0;
  border: 0;
  background: none;
}

.pane :deep(div:has(+ button + pre) > .iconify) {
  display: none;
}

.pane :deep(div:has(+ button + pre) > span) {
  color: inherit;
  font-family: var(--font-mono);
  font-size: 14px;
  font-weight: 600;
}

.pane :deep(button) {
  top: -4px;
  right: 0;
}

.pane :deep(pre) {
  margin-top: 18px;
  padding: 0;
  border: 0;
  background: none;
  font-size: 14.5px;
  line-height: 1.8;
  font-variant-ligatures: none;
  white-space: pre;
}

.pane :deep(pre code) {
  font-family: var(--font-mono);
}

/* The site's syntax colors, with more contrast for the tinted panel. */
.pane :deep(pre .line span) {
  color: oklch(from var(--shiki-light) 0.45 c h);
}

/* Docus sets the dark ones with !important. */
.dark .pane :deep(pre .line span) {
  color: color-mix(in oklab, var(--shiki-dark) 75%, var(--ink)) !important;
}

dl {
  display: grid;
  gap: 8px;
  margin-top: auto;
  padding-top: 24px;
  font-family: var(--font-mono);
  font-size: 14px;
}

dl > div {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 2px 16px;
  padding: 11px 16px;
  border-radius: 12px;
  background: var(--paper);
}

dd {
  font-weight: 600;
}

@keyframes show {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}

@media (max-width: 1100px) {
  .steps {
    grid-template-columns: minmax(0, 1fr);
  }

  .panel {
    padding: 24px 22px;
  }

  .pane:not(.selected) {
    display: none;
  }
}

@media (max-width: 600px) {
  .choices button {
    padding: 18px 20px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .pane.selected {
    animation: none;
  }

  .choices button,
  .choices .iconify {
    transition: none;
  }
}
</style>
