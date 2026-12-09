# AGENTS.md

See [README.md](README.md) for what the module does and [CONTRIBUTING.md](CONTRIBUTING.md) for setup, commands and conventions.

## Layout

- `src/module.ts`: the module, at build time.
- `src/runtime/`: runtime code for the server, the app, and shared between both. Code that differs between Nitro v2 and v3 is in `v2.ts`/`v3.ts` files.
- `test/`: integration tests, each building an app from `test/fixtures/`; unit tests in `test/unit/`.
- `playground/`: an app for trying the module by hand.
- `docs/`: the docs site, a separate pnpm project.

## Keep in mind

- Tenant isolation comes first: no response, cache entry, storage key, header or redirect may let one tenant's data or visitors reach another. Changes that touch these need a test with two tenants.
