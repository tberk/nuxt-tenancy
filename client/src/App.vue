<script setup lang="ts">
import { computed, ref } from 'vue'
import { useHost } from './host'
import InspectorView from './InspectorView.vue'
import RequestsView from './RequestsView.vue'
import TenantsView from './TenantsView.vue'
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

/** The views of the tab: the page it is open on, the dev server, and a switch to another tenant. */
const VIEWS = [
  { id: 'inspector', label: 'Inspector' },
  { id: 'requests', label: 'Requests' },
  { id: 'tenants', label: 'Tenants' },
] as const
type View = typeof VIEWS[number]['id']

/** Where the view is remembered, in the storage of the app's origin: the tab is loaded again with every page. */
const VIEW_KEY = 'nuxt-tenancy:devtools-view'

function readView(): View {
  try {
    const stored = localStorage.getItem(VIEW_KEY)
    return VIEWS.find(item => item.id === stored)?.id ?? 'inspector'
  }
  catch {
    return 'inspector'
  }
}

const view = ref<View>(readView())

function show(id: View): void {
  view.value = id
  try {
    localStorage.setItem(VIEW_KEY, id)
  }
  catch {
    // Without storage the view is the inspector on the next load.
  }
}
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
      <nav
        class="views"
        aria-label="Views"
      >
        <button
          v-for="item in VIEWS"
          :key="item.id"
          type="button"
          class="view"
          :aria-current="view === item.id ? 'page' : undefined"
          :data-testid="`view-${item.id}`"
          @click="show(item.id)"
        >
          {{ item.label }}
        </button>
      </nav>
    </header>

    <!-- The dev server answers for itself, with or without the app's snapshot. -->
    <RequestsView v-if="view === 'requests'" />

    <!-- Keeps the page's path when the app has published a snapshot, and opens the home page without one. -->
    <TenantsView
      v-else-if="view === 'tenants'"
      :snapshot="snapshot"
    />

    <p
      v-else-if="problem"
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
