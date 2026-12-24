<script setup lang="ts">
const { command } = defineProps<{ command: string }>()

const line = useTemplateRef('line')
const label = ref('Copy')
let timer: ReturnType<typeof setTimeout> | undefined

async function copy() {
  try {
    await navigator.clipboard.writeText(command)
    label.value = 'Copied'
  }
  catch {
    // Without clipboard access, select the command to copy by hand.
    if (line.value)
      window.getSelection()?.selectAllChildren(line.value)
    label.value = 'Selected'
  }
  clearTimeout(timer)
  timer = setTimeout(() => label.value = 'Copy', 2200)
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="install">
    <code ref="line">{{ command }}</code>
    <div class="actions">
      <button
        type="button"
        @click="copy"
      >
        <UIcon
          name="i-lucide-copy"
          class="size-4.5 shrink-0"
        />
        <span aria-live="polite">{{ label }}</span>
      </button>
      <slot />
    </div>
  </div>
</template>

<style scoped>
.install {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 18px 24px;
  padding: 24px 24px 24px 32px;
  border-radius: 22px;
  background: var(--bar);
}

.landing .install code {
  font-family: var(--font-mono);
  font-size: clamp(1.0625rem, 2vw, 1.625rem);
  font-weight: 500;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

button {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-height: 48px;
  padding: 0 20px;
  border-radius: 12px;
  background: var(--on-bar);
  font-size: 17px;
  font-weight: 600;
  cursor: pointer;
}
</style>
