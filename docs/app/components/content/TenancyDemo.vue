<script setup lang="ts">
interface Example {
  host: string
  state: 'tenant' | 'apex' | 'unknown'
  tenantId?: string
  resolver?: string
  name: string
  tagline: string
  color: string
  icon: string
}

const examples: Example[] = [
  { host: 'acme.example.com', state: 'tenant', tenantId: 'acme', resolver: 'subdomain', name: 'Acme Corp', tagline: 'Rockets, anvils and more', color: '#f43f5e', icon: 'i-lucide-rocket' },
  { host: 'globex.io', state: 'tenant', tenantId: 'globex', resolver: 'customDomain', name: 'Globex', tagline: 'Global exports, local service', color: '#3b82f6', icon: 'i-lucide-globe' },
  { host: 'hooli.example.com', state: 'tenant', tenantId: 'hooli', resolver: 'lookup', name: 'Hooli', tagline: 'Making the world a better place', color: '#f59e0b', icon: 'i-lucide-sparkles' },
  { host: 'example.com', state: 'apex', name: 'Your product', tagline: 'Sign up and get your own subdomain', color: '#00dc82', icon: 'i-lucide-house' },
  { host: 'unknown.test', state: 'unknown', name: '404', tagline: 'Not a tenant: answered before any route runs', color: '#71717a', icon: 'i-lucide-ban' },
]

// `index` is the host being typed, `shown` the one whose page is displayed.
const index = ref(0)
const shown = ref(0)
const typed = ref(examples[0]!.host)
const phase = ref<'typing' | 'resolved'>('resolved')
const paused = ref(false)
const current = computed(() => examples[shown.value]!)

const result = computed(() => {
  const e = current.value
  if (e.state === 'tenant')
    return [['state', `'tenant'`], ['tenantId', `'${e.tenantId}'`], ['resolver', `'${e.resolver}'`]]
  if (e.state === 'apex')
    return [['state', `'apex'`], ['tenantId', 'null'], ['rootDomain', `'${e.host}'`]]
  return [['state', `'unknown'`], ['tenantId', 'null'], ['reason', `'no-match'`]]
})

let timer: ReturnType<typeof setTimeout> | undefined
let reducedMotion = false

function wait(ms: number) {
  return new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms)
  })
}

async function show(next: number, animate: boolean) {
  clearTimeout(timer)
  index.value = next
  const host = examples[next]!.host
  if (!animate) {
    typed.value = host
    shown.value = next
    phase.value = 'resolved'
    return
  }
  phase.value = 'typing'
  typed.value = ''
  for (const char of host) {
    typed.value += char
    await wait(45 + Math.random() * 45)
    if (index.value !== next)
      return
  }
  await wait(250)
  if (index.value === next) {
    shown.value = next
    phase.value = 'resolved'
  }
}

async function loop() {
  while (!reducedMotion) {
    await wait(3600)
    if (paused.value)
      continue
    await show((index.value + 1) % examples.length, true)
  }
}

function select(i: number) {
  paused.value = true
  show(i, !reducedMotion)
}

onMounted(() => {
  reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!reducedMotion)
    loop()
})

onBeforeUnmount(() => {
  reducedMotion = true
  clearTimeout(timer)
})
</script>

<template>
  <div
    class="tenancy-demo"
    :style="{ '--tenant': current.color }"
    @mouseenter="paused = true"
    @mouseleave="paused = false"
  >
    <div
      class="glow"
      aria-hidden="true"
    />

    <div class="window">
      <div class="bar">
        <span
          class="dots"
          aria-hidden="true"
        ><i /><i /><i /></span>
        <div class="address">
          <UIcon
            :name="examples[index]!.state === 'unknown' ? 'i-lucide-shield-alert' : 'i-lucide-lock'"
            class="size-3.5 shrink-0"
          />
          <span class="host">https://<b>{{ typed }}</b><span
            v-if="phase === 'typing'"
            class="caret"
          /></span>
        </div>
      </div>

      <div
        class="page"
        :class="[`is-${current.state}`, { 'is-typing': phase === 'typing' }]"
      >
        <div class="brand">
          <span class="logo"><UIcon
            :name="current.icon"
            class="size-5"
          /></span>
          <div>
            <p class="name">
              {{ current.name }}
            </p>
            <p class="tagline">
              {{ current.tagline }}
            </p>
          </div>
        </div>
        <div
          class="skeleton"
          aria-hidden="true"
        >
          <span style="width: 92%" /><span style="width: 78%" /><span style="width: 64%" />
        </div>
        <div
          class="tiles"
          aria-hidden="true"
        >
          <span /><span /><span />
        </div>
      </div>

      <div
        class="code"
        :class="{ 'is-typing': phase === 'typing' }"
      >
        <p class="comment">
          // getTenancy(event)
        </p>
        <p>{</p>
        <p
          v-for="[key, value] in result"
          :key="key"
          class="line"
        >
          <span class="key">{{ key }}</span>: <span class="value">{{ value }}</span>,
        </p>
        <p>}</p>
      </div>
    </div>

    <div
      class="hosts"
      role="group"
      aria-label="Example hosts"
    >
      <button
        v-for="(example, i) in examples"
        :key="example.host"
        type="button"
        :aria-pressed="i === index"
        :style="{ '--dot': example.color }"
        @click="select(i)"
        @focus="paused = true"
      >
        <span class="dot" />{{ example.host }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.tenancy-demo {
  position: relative;
  width: 100%;
  max-width: 34rem;
  margin-inline: auto;
}

.glow {
  position: absolute;
  inset: -12% -8%;
  z-index: 0;
  background: radial-gradient(closest-side, color-mix(in oklab, var(--tenant) 35%, transparent), transparent);
  filter: blur(40px);
  opacity: 0.55;
  transition: background 0.8s ease;
  pointer-events: none;
}

.window {
  position: relative;
  z-index: 1;
  overflow: hidden;
  border: 1px solid var(--ui-border);
  border-radius: 1rem;
  background: color-mix(in oklab, var(--ui-bg) 85%, transparent);
  backdrop-filter: blur(12px);
  box-shadow: 0 24px 60px -24px color-mix(in oklab, var(--tenant) 45%, transparent);
  transition: box-shadow 0.8s ease;
}

.bar {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  border-bottom: 1px solid var(--ui-border);
  background: var(--ui-bg-muted);
}

.dots {
  display: flex;
  gap: 0.375rem;
}

.dots i {
  width: 0.625rem;
  height: 0.625rem;
  border-radius: 999px;
  background: var(--ui-border-accented);
}

.address {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
  padding: 0.375rem 0.75rem;
  border-radius: 0.5rem;
  background: var(--ui-bg);
  color: var(--ui-text-muted);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 0.8125rem;
}

.host {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.host b {
  color: var(--ui-text-highlighted);
  font-weight: 500;
}

.caret {
  display: inline-block;
  width: 1px;
  height: 1em;
  margin-left: 1px;
  vertical-align: -0.15em;
  background: var(--ui-text-highlighted);
  animation: blink 1s steps(1) infinite;
}

.page {
  padding: 1.25rem;
  transition: opacity 0.3s ease, filter 0.3s ease;
}

.page.is-typing,
.code.is-typing {
  opacity: 0.35;
  filter: blur(2px);
}

.brand {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.logo {
  display: grid;
  place-items: center;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 0.75rem;
  background: var(--tenant);
  color: white;
  transition: background 0.5s ease;
}

.name {
  color: var(--ui-text-highlighted);
  font-weight: 600;
}

.tagline {
  color: var(--ui-text-muted);
  font-size: 0.8125rem;
}

.skeleton {
  display: grid;
  gap: 0.5rem;
  margin-top: 1rem;
}

.skeleton span {
  height: 0.5rem;
  border-radius: 999px;
  background: var(--ui-bg-accented);
}

.tiles {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.5rem;
  margin-top: 1rem;
}

.tiles span {
  height: 3rem;
  border-radius: 0.5rem;
  background: color-mix(in oklab, var(--tenant) 14%, var(--ui-bg-muted));
  transition: background 0.5s ease;
}

.is-unknown .skeleton span,
.is-unknown .tiles span {
  opacity: 0.35;
}

.code {
  padding: 0.875rem 1.25rem;
  border-top: 1px solid var(--ui-border);
  background: var(--ui-bg-muted);
  color: var(--ui-text-muted);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 0.8125rem;
  line-height: 1.6;
  transition: opacity 0.3s ease, filter 0.3s ease;
}

.code .comment {
  color: var(--ui-text-dimmed);
}

.code .line {
  padding-left: 1rem;
}

.code .key {
  color: var(--ui-text-highlighted);
}

.code .value {
  color: var(--tenant);
  transition: color 0.5s ease;
}

.hosts {
  position: relative;
  z-index: 1;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.5rem;
  margin-top: 1.25rem;
}

.hosts button {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.25rem 0.625rem;
  border: 1px solid var(--ui-border);
  border-radius: 999px;
  color: var(--ui-text-muted);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 0.75rem;
  cursor: pointer;
  transition: color 0.2s ease, border-color 0.2s ease;
}

.hosts button:hover,
.hosts button[aria-pressed='true'] {
  border-color: var(--dot);
  color: var(--ui-text-highlighted);
}

.hosts button:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: 2px;
}

.dot {
  width: 0.4rem;
  height: 0.4rem;
  border-radius: 999px;
  background: var(--dot);
}

@keyframes blink {
  50% {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .glow,
  .window,
  .page,
  .code,
  .logo,
  .tiles span,
  .code .value {
    transition: none;
  }

  .caret {
    animation: none;
  }
}
</style>
