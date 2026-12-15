<script setup lang="ts">
import { computed } from 'vue'
import { useHost } from './host'
import InspectorView from './InspectorView.vue'
import type { HostProblem } from './host'

const { snapshot, problem } = useHost()

const PROBLEMS: Record<HostProblem, string> = {
  'no-parent': 'Open this page from the Tenancy tab of Nuxt DevTools, in the app.',
  'cross-origin': 'The app is on another origin, so the tab cannot read it.',
  'no-host': 'The app has not published its tenancy. Reload the page, and check that it runs with nuxt dev.',
  'version': 'The app runs another version of Nuxt Tenancy than this tab. Reload the page.',
}

// Relative to the page in the build, absolute below the tab's URL from source.
const icon = `${import.meta.env.BASE_URL}icon.svg`

const json = computed(() => JSON.stringify(snapshot.value, null, 2))
</script>

<template>
  <main class="tab">
    <header class="header">
      <img
        class="logo"
        :src="icon"
        alt=""
        width="20"
        height="20"
      >
      <h1>Tenancy</h1>
    </header>

    <p
      v-if="problem"
      class="notice"
      role="status"
      data-testid="problem"
    >
      {{ PROBLEMS[problem] }}
    </p>

    <!-- Nothing while the app is given time to publish its snapshot. -->
    <template v-else-if="snapshot">
      <InspectorView :snapshot="snapshot" />
      <details class="raw">
        <summary>Raw snapshot</summary>
        <p class="hint">
          What the app has in the browser for this page, as this tab reads it. Worth adding to a bug report.
        </p>
        <pre
          class="code"
          data-testid="snapshot"
        >{{ json }}</pre>
      </details>
    </template>
  </main>
</template>
