<!-- Five hosts, one app: follows a request from its host through the app to the response. -->
<script setup lang="ts">
const requests = [
  { host: 'acme.example.com', color: '#f43f5e', icon: 'i-lucide-rocket', response: 'Hello, acme', status: 200, result: { state: `'tenant'`, tenantId: `'acme'`, source: `'static'` } },
  { host: 'globex.io', color: '#3b82f6', icon: 'i-lucide-globe', response: 'Hello, globex', status: 200, result: { state: `'tenant'`, tenantId: `'globex'`, source: `'static'` } },
  { host: 'hooli.example.com', color: '#f59e0b', icon: 'i-lucide-sparkles', response: 'Hello, hooli', status: 200, result: { state: `'tenant'`, tenantId: `'hooli'`, source: `'lookup'` } },
  { host: 'example.com', color: '#00b86b', icon: 'i-lucide-house', response: 'Welcome', status: 200, result: { state: `'apex'`, tenantId: 'null', rootDomain: `'example.com'` } },
  { host: 'unknown.test', color: '#7d8a84', icon: 'i-lucide-ban', response: 'Unknown host', status: 404, result: { state: `'unknown'`, tenantId: 'null', reason: `'no-match'` } },
]

// The rows sit 82 units apart. The app is level with the middle one.
const wires = {
  in: requests.map((_, i) => `M0 ${34 + i * 82}C100 ${34 + i * 82} 90 198 190 198`),
  out: requests.map((_, i) => `M0 198C100 198 90 ${34 + i * 82} 190 ${34 + i * 82}`),
}

const active = ref(0)
// The request whose result the app shows, until the active one arrives.
const resolved = ref(0)
const phase = ref<'request' | 'app' | 'response'>('response')
// Off for the first request, so the page loads with its line in place.
const moved = ref(false)

let picked = false
let interval: ReturnType<typeof setInterval> | undefined
let timers: ReturnType<typeof setTimeout>[] = []
let reducedMotion: MediaQueryList | undefined

function stop() {
  clearInterval(interval)
  timers.forEach(clearTimeout)
  timers = []
}

function arrive() {
  resolved.value = active.value
  phase.value = 'app'
}

function send(index: number) {
  if (index === active.value)
    return
  timers.forEach(clearTimeout)
  active.value = index
  if (reducedMotion?.matches) {
    resolved.value = index
    phase.value = 'response'
    return
  }
  moved.value = true
  phase.value = 'request'
  timers = [
    setTimeout(arrive, 900),
    setTimeout(() => phase.value = 'response', 1780),
  ]
}

function pick(index: number) {
  picked = true
  clearInterval(interval)
  send(index)
}

function sync() {
  stop()
  arrive()
  phase.value = 'response'
  if (!picked && !reducedMotion?.matches)
    interval = setInterval(() => send((active.value + 1) % requests.length), 5200)
}

onMounted(() => {
  reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  reducedMotion.addEventListener('change', sync)
  sync()
})

onBeforeUnmount(() => {
  stop()
  reducedMotion?.removeEventListener('change', sync)
})
</script>

<template>
  <div
    class="flow"
    :style="{ '--active': requests[active]!.color }"
  >
    <div
      class="column"
      role="group"
      aria-label="Example hosts"
    >
      <button
        v-for="(request, i) in requests"
        :key="request.host"
        type="button"
        class="host"
        :aria-pressed="i === active"
        :style="{ '--color': request.color }"
        @click="pick(i)"
      >
        <span class="dot" />{{ request.host }}
      </button>
    </div>

    <template
      v-for="(paths, side) in wires"
      :key="side"
    >
      <div
        v-if="side === 'out'"
        class="app"
      >
        <AppLogoMark class="size-20 shrink-0" />
        <strong>Your Nuxt app</strong>
        <div class="result">
          <p>getTenancy(event)</p>
          <div :class="{ waiting: phase === 'request' }">
            <p
              v-for="(value, key) in requests[resolved]!.result"
              :key="key"
            >
              {{ key }}: <b>{{ value }}</b>
            </p>
          </div>
        </div>
      </div>

      <svg
        class="wires"
        viewBox="0 0 190 396"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          v-for="path in paths"
          :key="path"
          class="wire"
          :d="path"
        />
        <template v-if="side === 'in' || phase !== 'request'">
          <path
            :key="`line-${active}`"
            class="line"
            :class="{ still: !moved }"
            pathLength="100"
            :d="paths[active]"
          />
          <path
            :key="`pulse-${active}`"
            class="pulse"
            pathLength="100"
            :d="paths[active]"
          />
        </template>
      </svg>
      <div
        class="drop"
        :class="{ late: side === 'out' }"
        aria-hidden="true"
      />
    </template>

    <div class="column responses">
      <div
        v-for="(request, i) in requests"
        :key="request.host"
        class="response"
        :class="{ active: i === active, lit: i === active && phase === 'response' }"
        :style="{ '--color': request.color }"
      >
        <span class="tile"><UIcon
          :name="request.icon"
          class="size-5"
        /></span>
        <strong>{{ request.response }}</strong>
        <span class="status">{{ request.status }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.flow {
  display: grid;
  grid-template-columns: 276px minmax(0, 1fr) 300px minmax(0, 1fr) 276px;
  align-items: center;
  width: 100%;
  text-align: left;
}

.column {
  display: grid;
  gap: 14px;
}

.host,
.response {
  display: flex;
  align-items: center;
  height: 68px;
  border: 2px solid var(--rule);
  border-radius: 18px;
  background: var(--paper);
  transition: border-color 0.45s, box-shadow 0.45s;
}

.host {
  gap: 12px;
  padding: 0 20px;
  font-family: var(--font-mono);
  font-size: 15px;
  font-weight: 500;
  cursor: pointer;
}

.host:hover {
  border-color: var(--wire);
}

.host[aria-pressed='true'],
.response.lit {
  border-color: var(--color);
}

.dark .host[aria-pressed='true'],
.dark .response.lit {
  box-shadow: 0 0 34px -8px var(--color);
}

.dot {
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--color);
}

.response {
  gap: 14px;
  padding: 0 20px 0 13px;
}

.response strong {
  flex: 1;
  font-weight: 600;
}

.status {
  color: var(--mute);
  font-family: var(--font-mono);
  font-size: 13px;
}

.tile {
  display: grid;
  flex: none;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 11px;
  background: color-mix(in oklab, var(--color) 16%, var(--paper));
  color: color-mix(in oklab, var(--color) 72%, var(--ink));
  transition: background 0.45s, color 0.45s;
}

.lit .tile {
  background: var(--color);
  color: #fff;
}

.app {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  padding: 34px 24px 24px;
  border-radius: 28px;
  background: var(--paper);
  box-shadow: var(--lift);
}

.dark .app {
  border: 1px solid #2b4a40;
}

.app strong {
  font-size: 21px;
  font-weight: 600;
}

.result {
  width: 100%;
  padding: 16px 18px;
  border-radius: 16px;
  background: var(--soft);
  font-family: var(--font-mono);
  font-size: 14px;
  line-height: 1.75;
}

.result > p {
  color: var(--mute);
}

.result > div {
  transition: opacity 0.3s;
}

.result > .waiting {
  opacity: 0.3;
}

.result b {
  font-weight: 600;
}

.wires {
  display: block;
  width: 100%;
  height: 396px;
  fill: none;
  stroke-linecap: round;
}

.wire {
  stroke: var(--wire);
  stroke-width: 2;
}

.line {
  stroke: var(--active);
  stroke-width: 3;
  stroke-dasharray: 100 200;
  animation: draw 0.91s cubic-bezier(0.45, 0.1, 0.4, 1);
}

.line.still {
  animation: none;
}

.dark .line {
  filter: drop-shadow(0 0 7px color-mix(in oklab, var(--active) 75%, transparent));
}

.pulse {
  stroke: var(--active);
  stroke-width: 9;
  stroke-dasharray: 2.5 200;
  stroke-dashoffset: 3;
  animation: run 2.6s cubic-bezier(0.45, 0.1, 0.4, 1) infinite;
}

/* Stands in for the wires when the diagram is stacked. */
.drop {
  display: none;
}

@keyframes draw {
  from {
    stroke-dashoffset: 100;
  }

  to {
    stroke-dashoffset: 0;
  }
}

@keyframes run {
  35%,
  100% {
    stroke-dashoffset: -101;
  }
}

@keyframes fall {
  0% {
    opacity: 1;
    transform: none;
  }

  35% {
    opacity: 1;
    transform: translateY(43px);
  }

  45%,
  100% {
    opacity: 0;
    transform: translateY(43px);
  }
}

@media (max-width: 1100px) {
  .flow {
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
  }

  .column {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
  }

  .host {
    gap: 9px;
    height: 44px;
    padding: 0 14px;
    border-radius: 99px;
    font-size: 13px;
  }

  .app,
  .responses {
    width: min(100%, 360px);
  }

  .response {
    width: 100%;
  }

  .response:not(.active),
  .wires {
    display: none;
  }

  .drop {
    display: block;
    position: relative;
    width: 3px;
    height: 44px;
    border-radius: 3px;
    background: var(--active);
    transition: background 0.45s;
  }

  .drop::after {
    content: '';
    position: absolute;
    top: -5px;
    left: -4px;
    width: 11px;
    height: 11px;
    border-radius: 50%;
    background: var(--active);
    animation: fall 2.6s cubic-bezier(0.45, 0.1, 0.4, 1) infinite;
  }

  .drop.late::after {
    animation-delay: 0.9s;
  }
}

@media (prefers-reduced-motion: reduce) {
  .host,
  .response,
  .tile,
  .drop,
  .result > div {
    transition: none;
  }

  .line {
    animation: none;
  }

  .pulse,
  .drop::after {
    display: none;
  }
}
</style>
