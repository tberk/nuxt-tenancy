<!-- A feature card with one of four pictures under its text. -->
<script setup lang="ts">
defineProps<{ to: string, picture: 'cache' | 'routes' | 'data' | 'devtools' }>()

const copies = [
  { host: 'acme.example.com', tenant: 'acme', color: '#f43f5e' },
  { host: 'globex.io', tenant: 'globex', color: '#3b82f6' },
]
const routes = [
  { path: '/dashboard', tenant: 200, apex: 404 },
  { path: '/pricing', tenant: 404, apex: 200 },
]
const screenshot = 'The Requests view of the Tenancy tab, listing hosts, the tenant each one resolved to and whether the request was let through.'
</script>

<template>
  <div
    class="card"
    :class="picture"
  >
    <LandingLink
      :to="to"
      cover
    >
      <template #title>
        <slot
          name="title"
          mdc-unwrap="p"
        />
      </template>
      <template #description>
        <slot
          name="description"
          mdc-unwrap="p"
        />
      </template>
    </LandingLink>

    <div
      v-if="picture === 'cache'"
      class="copies"
    >
      <div
        v-for="copy in copies"
        :key="copy.host"
        :style="{ '--color': copy.color }"
      >
        <p class="mono">
          <i />{{ copy.host }}<b>/blog</b>
        </p>
        <p class="label">
          Cached for {{ copy.tenant }}
        </p>
      </div>
    </div>

    <table v-else-if="picture === 'routes'">
      <thead>
        <tr class="label">
          <td />
          <th scope="col">
            Tenant
          </th>
          <th scope="col">
            Apex
          </th>
        </tr>
      </thead>
      <tbody class="mono">
        <tr
          v-for="route in routes"
          :key="route.path"
        >
          <th scope="row">
            {{ route.path }}
          </th>
          <td
            v-for="status in [route.tenant, route.apex]"
            :key="status"
            class="status"
            :class="{ ok: status === 200 }"
          >
            <span>{{ status }}</span>
          </td>
        </tr>
      </tbody>
    </table>

    <div
      v-else-if="picture === 'data'"
      class="fields"
    >
      <p class="label">
        Reaches the browser
      </p>
      <p class="public mono">
        <span>id</span><span>public.name</span><span>public.theme</span>
      </p>
      <p class="label">
        Stays on the server
      </p>
      <p class="private mono">
        <UIcon
          name="i-lucide-lock"
          class="size-4 shrink-0"
        />private.databaseUrl
      </p>
    </div>

    <div
      v-else
      class="screenshot"
    >
      <img
        src="/devtools/requests.png"
        :alt="screenshot"
        width="1950"
        height="2224"
        loading="lazy"
        class="dark:hidden"
      >
      <img
        src="/devtools/requests-dark.png"
        :alt="screenshot"
        width="1950"
        height="2224"
        loading="lazy"
        class="hidden dark:block"
      >
    </div>
  </div>
</template>

<style scoped>
.card {
  position: relative;
  display: flex;
  flex-direction: column;
  grid-column: span 7;
  justify-content: space-between;
  gap: 28px;
  overflow: hidden;
  padding: 30px;
  border-radius: 22px;
}

.dark .card {
  --paper: rgb(255 255 255 / 0.085);
  --mute: #b9c7c4;
}

.cache {
  background: var(--card-blue);
}

.routes {
  grid-column: span 5;
  background: var(--card-red);
}

.data {
  grid-column: span 5;
  background: var(--card-amber);
}

.devtools {
  background: var(--card-green);
}

.card:hover :deep(.arrow) {
  transform: translateX(4px);
}

.mono {
  font-family: var(--font-mono);
  font-size: 14px;
}

.label {
  color: var(--mute);
  font-size: 15px;
}

.copies {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(230px, 100%), 1fr));
  gap: 14px;
}

.copies > div {
  display: grid;
  gap: 8px;
  padding: 16px 18px;
  border-radius: 14px;
  background: var(--paper);
  animation: hit 5.2s ease-in-out infinite;
}

.copies > div + div {
  animation-delay: 2.6s;
}

.copies .mono {
  overflow-wrap: anywhere;
}

.copies i {
  display: inline-block;
  width: 9px;
  height: 9px;
  margin-right: 9px;
  border-radius: 50%;
  background: var(--color);
}

.copies b {
  font-weight: 600;
}

table {
  width: calc(100% + 16px);
  margin: -8px;
  border-spacing: 8px;
  border-collapse: separate;
}

th {
  font-weight: 400;
}

th[scope='row'] {
  text-align: left;
}

th[scope='col'] {
  width: 84px;
}

.status span {
  display: block;
  padding: 8px 0;
  border: 1px dashed color-mix(in oklab, var(--ink) 28%, transparent);
  border-radius: 10px;
  color: var(--mute);
  text-align: center;
}

.status.ok span {
  border-color: transparent;
  background: var(--paper);
  color: inherit;
  font-weight: 600;
}

.fields {
  display: grid;
  gap: 8px;
}

.public {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
}

.public span {
  padding: 9px 13px;
  border-radius: 10px;
  background: var(--paper);
}

.private {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--vault);
  color: var(--vault-text);
}

.screenshot {
  height: 236px;
  margin: 0 -30px -30px 0;
  overflow: hidden;
  border-radius: 14px 0 22px;
  background: #fff;
}

.dark .screenshot {
  background: #151518;
}

.screenshot img {
  width: max(118%, 640px);
  max-width: none;
  height: auto;
}

@keyframes hit {
  0%,
  50%,
  100% {
    box-shadow: 0 0 0 2px transparent;
  }

  12%,
  36% {
    box-shadow: 0 0 0 2px var(--color);
  }
}

@media (max-width: 1100px) {
  .card {
    grid-column: 1 / -1;
  }
}

@media (max-width: 600px) {
  .card {
    padding: 24px 22px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .copies > div {
    animation: none;
  }
}
</style>
