<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRequests } from './poll'
import type { RequestsOptions, RequestsProblem } from './poll'
import { describeCache, describeRequest, filterRequests, formatTime, getSetupRows } from './requests'

/**
 * The view of the dev server: its recent resolutions on every host, with the
 * resolvers each one asked, the scope of its route and what the module did
 * with it, then the numbers of the lookup resolver's cache and the options
 * that decide how a host resolves. It asks the dev server while it is on
 * screen, and every value of the app is rendered as text.
 */
const props = defineProps<{ connection?: RequestsOptions }>()

const { data, problem, updatedAt, paused, refresh } = useRequests(props.connection)

const PROBLEMS: Record<RequestsProblem, string> = {
  unreachable: 'The dev server did not answer with its requests. They are recorded in nuxt dev with Nuxt DevTools v4: check that the server is running, and restart it after an update of the module.',
  version: 'The dev server runs another version of Nuxt Tenancy than this tab. Reload the page.',
}

const filter = ref('')
/** The id of the newest request when the list was cleared. Older ones stay on the server, and hidden. */
const clearedAt = ref(0)
watch(() => data.value?.recorderId, () => {
  clearedAt.value = 0
})

const rows = computed(() => (data.value?.requests ?? []).map(request => describeRequest(request, data.value!.options.resolvers)))
const shown = computed(() => filterRequests(rows.value, filter.value, clearedAt.value))
const setup = computed(() => data.value ? getSetupRows(data.value.options) : [])
const cache = computed(() => data.value?.cache ? describeCache(data.value.cache) : null)

const status = computed(() => {
  if (!data.value)
    return ''
  const { requests, total, limit } = data.value
  const kept = total > requests.length ? `the last ${requests.length} of ${total} requests` : `${requests.length} request${requests.length === 1 ? '' : 's'}`
  const count = shown.value.length === requests.length ? kept : `${shown.value.length} of ${kept}`
  return `${count}, up to ${limit} kept${updatedAt.value ? `. Updated ${formatTime(updatedAt.value)}` : ''}${paused.value ? ', paused' : ''}.`
})

function clear(): void {
  clearedAt.value = data.value?.requests[0]?.id ?? clearedAt.value
}
</script>

<template>
  <div
    class="requests-view"
    data-testid="requests"
  >
    <p
      v-if="problem"
      class="notice"
      role="status"
      data-testid="requests-problem"
    >
      {{ PROBLEMS[problem] }}
    </p>

    <template v-if="data">
      <section
        class="log"
        aria-labelledby="log-title"
      >
        <div class="toolbar">
          <h2 id="log-title">
            Requests
          </h2>
          <input
            v-model="filter"
            class="filter"
            type="search"
            placeholder="Filter by host, path, tenant or outcome"
            aria-label="Filter requests"
            data-testid="requests-filter"
          >
          <button
            type="button"
            class="button"
            :aria-pressed="paused"
            data-testid="requests-pause"
            @click="paused = !paused"
          >
            {{ paused ? 'Resume' : 'Pause' }}
          </button>
          <button
            type="button"
            class="button"
            data-testid="requests-refresh"
            @click="refresh()"
          >
            Refresh
          </button>
          <button
            type="button"
            class="button"
            data-testid="requests-clear"
            @click="clear"
          >
            Clear
          </button>
        </div>
        <p
          class="hint"
          role="status"
          data-testid="requests-status"
        >
          {{ status }}
        </p>

        <ol
          v-if="shown.length"
          :key="data.recorderId"
          class="request-list"
        >
          <li
            v-for="row in shown"
            :key="row.id"
          >
            <details
              class="request"
              :data-state="row.kind"
              :data-outcome="row.outcome.kind"
              :data-request="`${row.host ?? ''}${row.path}`"
            >
              <summary>
                <time
                  class="request-time"
                  :datetime="row.timestamp"
                  :title="row.timestamp"
                >{{ row.time }}</time>
                <span class="request-url">
                  <span class="request-method">{{ row.method }}</span>
                  <span
                    class="request-host"
                    :class="{ none: row.host === null }"
                  >{{ row.host ?? 'Malformed host' }}</span><span class="request-path">{{ row.path }}</span>
                  <span
                    v-if="row.overriddenAs"
                    class="request-as"
                    data-part="override"
                  >as {{ row.overriddenAs }}</span>
                </span>
                <span class="request-result">
                  <span
                    class="badge"
                    :data-tone="row.state.tone"
                    data-part="state"
                  >{{ row.state.label }}</span>
                  <span
                    v-if="row.tenant"
                    class="request-tenant"
                    data-part="tenant"
                  ><code>{{ row.tenant.id }}</code> by {{ row.tenant.resolver }}</span>
                  <span
                    v-if="row.lookup"
                    class="request-lookup"
                    data-part="lookup"
                  >{{ row.lookup }}</span>
                </span>
                <span
                  class="request-outcome result"
                  :data-tone="row.outcome.tone"
                  data-part="outcome"
                >{{ row.outcome.label }}</span>
              </summary>

              <div class="request-body">
                <p data-part="text">
                  {{ row.text }}
                </p>
                <p
                  v-for="note in row.notes"
                  :key="note"
                  class="hint"
                  data-part="note"
                >
                  {{ note }}
                </p>

                <table
                  v-if="row.steps.length"
                  class="sources"
                  data-part="steps"
                >
                  <thead>
                    <tr>
                      <th scope="col">
                        Resolver
                      </th>
                      <th scope="col">
                        Answer
                      </th>
                      <th scope="col">
                        How
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="step in row.steps"
                      :key="step.resolver"
                      :data-resolver="step.resolver"
                    >
                      <th scope="row">
                        <code>{{ step.resolver }}</code>
                      </th>
                      <td>
                        <span
                          class="result"
                          :data-tone="step.tone"
                        >{{ step.result }}</span>
                      </td>
                      <td :class="{ none: !step.detail }">
                        {{ step.detail ?? '' }}
                      </td>
                    </tr>
                  </tbody>
                </table>

                <table
                  v-if="row.scopes.length"
                  class="sources"
                  data-part="scopes"
                >
                  <thead>
                    <tr>
                      <th scope="col">
                        Scope source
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
                      v-for="scope in row.scopes"
                      :key="scope.source"
                      :data-source="scope.source"
                    >
                      <th scope="row">
                        {{ scope.label }}
                        <span
                          v-if="scope.hint"
                          class="source-hint"
                        >{{ scope.hint }}</span>
                      </th>
                      <td><code>{{ scope.scope }}</code></td>
                      <td>
                        <span
                          class="result"
                          :data-tone="scope.tone"
                        >{{ scope.result }}</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
                <p
                  v-else-if="row.scopeNote"
                  class="hint"
                  data-part="no-scope"
                >
                  {{ row.scopeNote }}
                </p>
              </div>
            </details>
          </li>
        </ol>
        <p
          v-else
          class="empty"
          data-testid="requests-empty"
        >
          {{ rows.length ? 'No request matches. Change the filter, or wait for the next request.' : 'The dev server has resolved no request yet.' }}
        </p>
      </section>

      <div class="cards">
        <section
          class="card"
          aria-labelledby="setup-title"
          data-testid="setup"
        >
          <h2 id="setup-title">
            How hosts resolve
          </h2>
          <dl class="rows">
            <div
              class="row"
              data-row="resolvers"
            >
              <dt>Resolvers</dt>
              <dd class="chain">
                <template
                  v-for="(name, index) in data.options.resolvers"
                  :key="name"
                >
                  <span
                    v-if="index"
                    class="chain-then"
                    aria-hidden="true"
                  >, then </span><span>{{ name }}</span>
                </template>
              </dd>
            </div>
            <div
              v-for="row in setup"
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
          <p class="hint">
            The first resolver that finds a tenant wins. A host that none finds is the apex on a root domain, and unknown anywhere else.
          </p>
        </section>

        <section
          class="card"
          aria-labelledby="cache-title"
          data-testid="cache"
        >
          <h2 id="cache-title">
            Lookup cache
          </h2>
          <template v-if="cache">
            <p data-testid="cache-text">
              {{ cache.text }}
            </p>
            <dl class="rows">
              <div
                v-for="row in cache.rows"
                :key="row.key"
                class="row"
                :data-row="row.key"
              >
                <dt>{{ row.label }}</dt>
                <dd>{{ row.value }}</dd>
              </div>
            </dl>
            <p class="hint">
              The answers of <code>server/tenancy.ts</code> kept in memory, and the lookups since the dev server started. What <code>getTenantLookupCacheStats()</code> returns.
            </p>
          </template>
          <p
            v-else
            class="empty"
          >
            The app has no lookup resolver in <code>server/tenancy.ts</code>, so nothing is cached.
          </p>
        </section>
      </div>
    </template>
  </div>
</template>
