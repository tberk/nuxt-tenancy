# AGENTS.md

See [README.md](README.md) for what the module does and [CONTRIBUTING.md](CONTRIBUTING.md) for setup, commands and conventions.

## Conventions

- Preserve tenant isolation. If a change could cause a request to use the wrong tenant's data or redirect to the wrong tenant, test it with two tenants.
- Keep public APIs consistent with existing Nuxt conventions. Cover new behaviour and edge cases with tests and update the docs and examples in the same change.

## Layout

- `src/module.ts`: the module, at build time.
- `src/runtime/`: runtime code for the server, the app, and shared between both. Code that differs between Nitro v2 and v3 is in `v2.ts`/`v3.ts` files.
- `src/devtools.ts` and `client/`: the Tenancy tab of Nuxt DevTools v4, in `nuxt dev` only. The Vite and Vue app in `client/` builds into `dist/client`. All three views share the contract in `src/runtime/shared/devtools.ts`.
  - Inspector reads the snapshot that `src/runtime/app/devtools.ts` publishes on the app's window.
  - Requests reads `/__tenancy/requests` for the resolutions recorded by `src/runtime/server/recorder.ts`.
  - Tenants reads `/__tenancy/tenants` for configured and recorded tenants. `client/src/switcher.ts` handles switching by link or development override.
- `src/runtime/test-utils/`: the public test helpers, published as `nuxt-tenancy/test-utils/e2e` (Node) and `nuxt-tenancy/test-utils/runtime` (Vitest's `nuxt` environment).
- `test/`: integration tests, each building an app from `test/fixtures/`; unit tests in `test/unit/`; component tests in Vitest's `nuxt` environment in `test/nuxt/`, with the app in `test/fixtures/runtime/`. Tests import the helpers by their package name, which `vitest.config.ts` maps to the source.
- `playground/`: an app for trying the module by hand.
- `docs/`: the docs site, a separate pnpm project.
