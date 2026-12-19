# Try Nuxt Tenancy locally

Run these commands from the **repository root** with [the project's Node and pnpm versions](../CONTRIBUTING.md#setup). The playground uses the local module. It needs no database or hosts-file changes.

```bash
pnpm install
pnpm dev
```

Open [localhost:3000](http://localhost:3000) or use the port Nuxt prints. Use a fresh document for each host. The home page shows the address, source and primary status from [`useTenancy()`](./pages/index.vue).

## Follow a request

1. Compare [Acme](http://acme.localhost:3000) and [Globex](http://globex.localhost:3000). Both come from [nuxt.config.ts](./nuxt.config.ts). Open Dashboard on each. Exports are enabled for Acme and disabled for Globex.
2. Compare [the plan endpoint](./server/api/plan.ts) with [the dashboard endpoint](./server/api/dashboard.ts). The second calls the first with `tenantFetch` and keeps its own request's tenant. The two calls from [the page](./pages/dashboard.vue) resolve independently. Open the Tenancy tab in Nuxt DevTools to trace them.
3. On [the apex](http://localhost:3000), follow Settings and then reload. Client navigation shows Nuxt's 404 page. The direct request hits a server rule and gets a plain 404. [Settings help](http://localhost:3000/settings/help) resets that rule to `any`. [Admin](http://admin.localhost:3000) is reserved, so even Pricing (apex only) is unavailable. An [unknown host](http://initech.localhost:3000) gets a plain 404 even on the home page.
4. Open [Hooli](http://hooli.localhost:3000). [server/tenancy.ts](./server/tenancy.ts) looks up the full host in a map and opts into local caching. Use the development override on the home page to try `umbrella.test`. Clear it on the same host before testing redirects.

The feature flag is public demo data. For private data, authenticate the visitor in the API, check their permissions for `requireTenant(event).id` and filter every read and write by that ID. A page scope alone leaves the API unprotected.

## Change a primary domain

| Start on the alias | Open Settings help directly | Expected destination |
| --- | --- | --- |
| [Shop](http://shop.localhost:3000) (configured) | [Shop help](http://shop.localhost:3000/settings/help) | `acme.localhost:3000/settings/help` |
| [Store](http://store.localhost:3000) (lookup) | [Store help](http://store.localhost:3000/settings/help) | `hooli.localhost:3000/settings/help` |

On either alias, inspect `/api/tenant`. The API stays on the alias and returns a link to the primary. Follow Settings help through the page navigation, then reload. Only the full request runs [the redirect middleware](./server/middleware/primary.ts). It verifies the destination, drops the query and sends a temporary redirect. A request with `?ticket=demo` stays on the alias.

Try swapping Acme's two addresses in config or setting Hooli's `primary.domain` to `store.localhost` in the resolver. Wait for Nuxt to restart, reload both hosts and check that the redirect reverses while the ID stays the same. Restore the original order and primary when done.

This exercise keeps both addresses with one owner. Before moving a real host between tenants, follow the [domain change checklist](../docs/content/2.guide/11.caching.md#changing-domains).
