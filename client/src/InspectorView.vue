<script setup lang="ts">
import { computed } from 'vue'
import type { DevtoolsSnapshot } from '../../src/runtime/shared/devtools'
import { describeOverride, describeRoute, describeState, getPublicRows, getResolutionRows } from './inspect'

/**
 * The view of the current page: how its host resolved, the scope of its
 * route from each source, and the tenant's public data. Everything on it is
 * worked out from the snapshot, so nothing of a state before stays on screen,
 * and every value of the app is rendered as text.
 */
const props = defineProps<{ snapshot: DevtoolsSnapshot }>()

const state = computed(() => describeState(props.snapshot))
const override = computed(() => describeOverride(props.snapshot))
const resolution = computed(() => getResolutionRows(props.snapshot))
const route = computed(() => describeRoute(props.snapshot))
const data = computed(() => getPublicRows(props.snapshot))
</script>

<template>
  <div
    class="inspector"
    data-testid="inspector"
  >
    <section
      class="summary"
      :data-tone="state.tone"
      :data-state="state.kind"
      data-testid="state"
      aria-labelledby="state-title"
    >
      <h2
        id="state-title"
        class="sr-only"
      >
        This page
      </h2>
      <p class="summary-line">
        <span
          class="badge"
          :data-tone="state.tone"
          data-testid="state-label"
        >{{ state.label }}</span>
        <span data-testid="state-text">{{ state.text }}</span>
      </p>
      <p
        v-if="override"
        class="summary-note"
        data-testid="override"
      >
        {{ override }}
      </p>
    </section>

    <div class="cards">
      <section
        class="card"
        aria-labelledby="resolution-title"
        data-testid="resolution"
      >
        <h2 id="resolution-title">
          Resolution
        </h2>
        <dl
          v-if="resolution.length"
          class="rows"
        >
          <div
            v-for="row in resolution"
            :key="row.key"
            class="row"
            :data-row="row.key"
          >
            <dt>{{ row.label }}</dt>
            <dd :class="{ none: row.value === null }">
              {{ row.value ?? 'None' }}
            </dd>
          </div>
        </dl>
        <p
          v-else
          class="empty"
        >
          {{ state.kind === 'pending' ? 'Nothing to show until the host is resolved.' : 'No host resolution is available for this page.' }}
        </p>
      </section>

      <section
        class="card"
        aria-labelledby="route-title"
        :data-route="route.kind"
        data-testid="route"
      >
        <h2 id="route-title">
          Route scope
        </h2>
        <p class="verdict">
          <code
            v-if="route.path !== null"
            class="path"
            data-testid="route-path"
          >{{ route.path }}</code>
          <span
            class="badge"
            :data-tone="route.tone"
            data-testid="route-label"
          >{{ route.label }}</span>
        </p>
        <p data-testid="route-text">
          {{ route.text }}
        </p>
        <p
          v-if="route.note"
          class="hint"
          data-testid="route-note"
        >
          {{ route.note }}
        </p>
        <table
          v-if="route.rows.length"
          class="sources"
        >
          <thead>
            <tr>
              <th scope="col">
                Source
              </th>
              <th scope="col">
                Scope
              </th>
              <th scope="col">
                For this host
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in route.rows"
              :key="row.source"
              :data-source="row.source"
            >
              <th scope="row">
                {{ row.label }}
                <span
                  v-if="row.hint"
                  class="source-hint"
                >{{ row.hint }}</span>
              </th>
              <td>
                <code v-if="row.scope !== null">{{ row.scope }}</code>
                <span
                  v-else
                  class="none"
                >None</span>
              </td>
              <td>
                <span
                  class="result"
                  :data-tone="row.tone"
                >{{ row.result }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <section
        class="card"
        aria-labelledby="data-title"
        data-testid="public-data"
      >
        <h2 id="data-title">
          Public data
        </h2>
        <template v-if="data">
          <dl
            v-if="data.length"
            class="rows"
          >
            <div
              v-for="row in data"
              :key="row.key"
              class="row"
              :data-row="row.key"
            >
              <dt><code>{{ row.label }}</code></dt>
              <dd>{{ row.value }}</dd>
            </div>
          </dl>
          <p
            v-else
            class="empty"
          >
            The tenant has no public data.
          </p>
          <p class="hint">
            From <code>useTenant().value?.public</code>. Private fields stay on the server.
          </p>
        </template>
        <p
          v-else
          class="empty"
        >
          {{ snapshot.bootstrap === 'resolved' ? 'This page has no tenant.' : 'No public snapshot is available.' }}
        </p>
      </section>
    </div>
  </div>
</template>
