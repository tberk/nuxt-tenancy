# AGENTS.md

See [README.md](README.md) for what the module does and [CONTRIBUTING.md](CONTRIBUTING.md) for setup, commands and conventions.

## Layout

- `src/module.ts`: the module, at build time.
- `src/runtime/`: runtime code for the server, the app, and shared between both. Code that differs between Nitro v2 and v3 is in `v2.ts`/`v3.ts` files.
- `src/devtools.ts` and `client/`: the Tenancy tab of Nuxt DevTools v4, in `nuxt dev` only. `client/` is a Vite and Vue app built into `dist/client`. Its Inspector view reads the snapshot that `src/runtime/app/devtools.ts` publishes on the app's window. Its Requests view reads `/__tenancy/requests`, which answers what `src/runtime/server/recorder.ts` recorded of the dev server's resolutions. Its Tenants view reads `/__tenancy/tenants`, which lists the tenants of the options and those the recorder saw, and switches tenant by links and the development override, worked out in `client/src/switcher.ts`. The contract of all three is in `src/runtime/shared/devtools.ts`.
- `src/runtime/test-utils/`: the public test helpers, published as `nuxt-tenancy/test-utils/e2e` (Node) and `nuxt-tenancy/test-utils/runtime` (Vitest's `nuxt` environment).
- `test/`: integration tests, each building an app from `test/fixtures/`; unit tests in `test/unit/`; component tests in Vitest's `nuxt` environment in `test/nuxt/`, with the app in `test/fixtures/runtime/`. Tests import the helpers by their package name, which `vitest.config.ts` maps to the source.
- `playground/`: an app for trying the module by hand.
- `docs/`: the docs site, a separate pnpm project.

## Keep in mind

- Tenant isolation comes first: no response, cache entry, storage key, header or redirect may let one tenant's data or visitors reach another. Changes that touch these need a test with two tenants.
