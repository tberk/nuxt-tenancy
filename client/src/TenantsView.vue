<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import type { DevtoolsSnapshot, DevtoolsTenantsResponse } from '../../src/runtime/shared/devtools'
import { getAppWindow } from './host'
import { describeSwitcher, loadTenants, openFreeHost } from './switcher'
import type { AppLocation, SwitchRow, TenantsProblem, Way } from './switcher'

/**
 * The view that changes tenant: the apex, the tenants of the module options
 * and those the dev server resolved, each with the ways to open it, and a
 * field for any other host. A host of this machine opens by its link; any
 * other through the development override
 * on the host the tab is open on. Links keep the path.
 */
const props = defineProps<{
  snapshot: DevtoolsSnapshot | null
  /** For tests: where to ask, how, where the app is, and how to go somewhere. */
  connection?: {
    url?: string
    fetch?: typeof fetch
    location?: AppLocation
    navigate?: (href: string) => void
  }
}>()

const PROBLEMS: Record<TenantsProblem, string> = {
  unreachable: 'The dev server did not answer with its tenants. They are listed in nuxt dev with Nuxt DevTools v4: check that the server is running, and restart it after an update of the module.',
  version: 'The dev server runs another version of Nuxt Tenancy than this tab. Reload the page.',
}

const SOURCES: Record<SwitchRow['source'], string> = {
  apex: 'roots and apex aliases',
  reserved: 'reservedSubdomains',
  tenants: 'tenants',
  seen: 'seen by the dev server',
}

const data = shallowRef<DevtoolsTenantsResponse | null>(null)
const problem = ref<TenantsProblem | null>(null)
const loading = ref(false)

async function refresh(): Promise<void> {
  loading.value = true
  const answer = await loadTenants(props.connection?.url, props.connection?.fetch)
  loading.value = false
  if (typeof answer === 'string') {
    problem.value = answer
    return
  }
  problem.value = null
  data.value = answer
}
onMounted(refresh)

const location = computed<AppLocation>(() => props.connection?.location ?? window.location)
const model = computed(() => data.value ? describeSwitcher({ data: data.value, location: location.value, snapshot: props.snapshot }) : null)

const host = ref('')
const error = ref('')

function navigate(href: string): void {
  if (props.connection?.navigate)
    props.connection.navigate(href)
  else
    getAppWindow().location.assign(href)
}

/** Opens a way in the app's window. A click with a modifier is the browser's, such as a new tab. */
function go(event: MouseEvent, href: string): void {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return
  event.preventDefault()
  navigate(href)
}

function submit(): void {
  if (!model.value || !data.value)
    return
  const target = openFreeHost(model.value, { host: host.value }, data.value, location.value)
  if ('error' in target) {
    error.value = target.error
    return
  }
  error.value = ''
  navigate(target.href)
}

function describeWay(way: Way): string {
  if (way.via === 'link')
    return `Opens ${way.label}, a host of this machine.`
  if (way.via === 'override')
    return `Opens ${location.value.hostname} as ${way.label}, through the development override.`
  return `${way.label} is not a host of this machine, and the development override is off.`
}
</script>

<template>
  <div
    class="tenants-view"
    data-testid="tenants"
  >
    <p
      v-if="problem"
      class="notice"
      role="status"
      data-testid="tenants-problem"
    >
      {{ PROBLEMS[problem] }}
    </p>

    <template v-if="model">
      <div
        v-if="model.override"
        class="summary"
        data-tone="warn"
        data-testid="override"
      >
        <p class="summary-line override-line">
          <span
            class="badge"
            data-tone="warn"
          >Override</span>
          <span>{{ model.override.text }}</span>
          <a
            class="button"
            :href="model.override.clearHref"
            data-testid="override-clear"
            @click="go($event, model.override.clearHref)"
          >Clear</a>
        </p>
      </div>

      <p
        v-if="model.mismatch && !problem"
        class="summary"
        data-tone="warn"
        role="status"
        data-testid="tenant-mismatch"
      >
        This page uses <code>{{ model.mismatch.pageId }}</code> for <code>{{ model.mismatch.host }}</code>.
        The dev server last resolved that host to <code>{{ model.mismatch.seenId }}</code>.
        Reload the page to resolve it again.
      </p>

      <section
        class="log"
        aria-labelledby="tenants-title"
      >
        <div class="toolbar">
          <h2 id="tenants-title">
            Tenants
          </h2>
          <button
            type="button"
            class="button"
            :disabled="loading"
            data-testid="tenants-refresh"
            @click="refresh()"
          >
            Refresh
          </button>
        </div>
        <p
          class="hint"
          data-testid="tenants-path"
        >
          <template v-if="model.keepsPath">
            Links keep <code>{{ model.path }}</code> without its query or fragment.
          </template>
          <template v-else>
            Without a page snapshot, links open the home page.
          </template>
          <template v-if="!model.overrideEnabled">
            The development override is off, so only hosts of this machine open from here.
          </template>
        </p>

        <ul class="tenant-list">
          <li
            v-for="row in model.rows"
            :key="row.key"
            class="tenant"
            :data-tenant="row.id ?? ''"
            :data-source="row.source"
            :data-current="row.current || undefined"
          >
            <div class="tenant-name">
              <code v-if="row.id">{{ row.id }}</code>
              <span
                v-else
                class="tenant-apex"
              >{{ row.source === 'reserved' ? 'Reserved' : 'Apex' }}</span>
              <span
                v-if="row.current"
                class="badge"
                data-tone="ok"
              >Current</span>
              <span class="tenant-source">{{ SOURCES[row.source] }}</span>
            </div>
            <div
              v-if="row.ways.length"
              class="ways"
            >
              <template
                v-for="way in row.ways"
                :key="way.key"
              >
                <a
                  v-if="way.href"
                  class="way"
                  :href="way.href"
                  :title="describeWay(way)"
                  :data-kind="way.kind"
                  :data-via="way.via"
                  :aria-current="way.current ? 'page' : undefined"
                  @click="go($event, way.href)"
                >
                  <span class="way-label">{{ way.label }}</span>
                  <span
                    v-if="way.role"
                    class="tenant-source"
                  >{{ way.role }}</span>
                  <span
                    v-if="way.via === 'override'"
                    class="way-via"
                  >override</span>
                </a>
                <span
                  v-else
                  class="way"
                  :title="describeWay(way)"
                  :data-kind="way.kind"
                  data-via="none"
                >
                  <span class="way-label">{{ way.label }}</span>
                  <span
                    v-if="way.role"
                    class="tenant-source"
                  >{{ way.role }}</span>
                  <span class="way-via">unavailable</span>
                </span>
              </template>
            </div>
            <p
              v-else
              class="hint tenant-none"
            >
              No known host is available.
            </p>
          </li>
        </ul>
        <p
          v-if="model.rows.length === 0"
          class="empty"
        >
          The module options list no root domain and no tenant. Open a host below.
        </p>
      </section>

      <div class="cards">
        <section
          class="card"
          aria-labelledby="open-title"
        >
          <h2 id="open-title">
            Open a host
          </h2>
          <form
            class="open-form"
            data-testid="open-host"
            @submit.prevent="submit"
          >
            <input
              v-model="host"
              class="filter"
              type="text"
              inputmode="url"
              autocomplete="off"
              spellcheck="false"
              placeholder="acme.io"
              aria-label="Host"
              data-testid="open-host-input"
            >
            <button
              type="submit"
              class="button"
            >
              Open
            </button>
          </form>
          <p
            v-if="error"
            class="form-error"
            role="alert"
            data-testid="open-host-error"
          >
            {{ error }}
          </p>
          <p class="hint">
            Enter a hostname without a scheme or path. The server checks its owner when you open it.
            <template v-if="model.overrideEnabled">
              Hosts outside this machine open on {{ location.hostname }} through the development override.
            </template>
          </p>
        </section>

        <section
          class="card"
          aria-labelledby="ways-title"
        >
          <h2 id="ways-title">
            How a link opens
          </h2>
          <dl class="rows">
            <div class="row">
              <dt>Link</dt>
              <dd class="none prose">
                Open the host directly. <code>*.localhost</code> resolves to this machine.
                <template v-if="model.overrideEnabled">
                  Any override on the destination host is cleared.
                </template>
              </dd>
            </div>
            <div
              v-if="model.overrideEnabled"
              class="row"
            >
              <dt>Override</dt>
              <dd class="none prose">
                Simulate another host on {{ location.hostname }} without changing DNS. Other tabs on this host share the cookie. Reload them after switching.
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </template>
  </div>
</template>
