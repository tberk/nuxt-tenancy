# Contributing

Requires Node.js 20.19+ and pnpm (the version is pinned in `package.json`).

```bash
# Install dependencies
pnpm install

# Generate type stubs
pnpm dev:prepare

# Develop with the playground
pnpm dev

# Build the playground
pnpm dev:build

# Lint and typecheck
pnpm lint
pnpm test:types

# Run Vitest
pnpm test
pnpm test:watch
```

`pnpm test` runs two Vitest projects: `node`, with the unit tests and the integration tests that build an app from `test/fixtures/`, and `nuxt`, with the component tests in `test/nuxt/`. Run one with `pnpm test --project nuxt`.

The browser tests need Chromium, installed once with `pnpm exec playwright-core install chromium`.

The playground has two tenants from `nuxt.config.ts`, served at `http://acme.localhost:3000` and `http://globex.localhost:3000`, a third from its `server/tenancy.ts` at `http://hooli.localhost:3000`, and `http://localhost:3000` as the apex. A fourth, on the custom domain `umbrella.test`, opens through the [development override](https://nuxt-tenancy.tberk.com/guide/local-development), linked from the home page. Its pages show [route scoping](https://nuxt-tenancy.tberk.com/guide/route-scoping): the dashboard and settings are for tenants only and the pricing page for the apex, and `http://admin.localhost:3000` is a reserved subdomain. Browsers resolve `*.localhost` to the loopback address, so no hosts-file edits are needed.

## The DevTools tab

The Tenancy tab of Nuxt DevTools is a small Vite and Vue app in `client/`. `pnpm prepack` builds it into `dist/client` after the module, and `pnpm client:build` builds it alone. In the playground and the tests the module runs from its source and builds the client itself, into the app's build directory, again on each change, so `pnpm dev` needs no extra step: reload the tab to see a change.

The tab's Inspector view reads the app's window, its Requests view reads `/__tenancy/requests`, where the dev server answers the resolutions it recorded, and its Tenants view reads `/__tenancy/tenants`, where it answers the tenants to switch to. The server records only in `nuxt dev` with DevTools v4: any other build gets `null` in place of the recorder, so the recording's code is left out of it, which `test/devtools-production.test.ts` checks.

DevTools turns itself off under a test runner, which sets `TEST`, `VITEST` and `NODE_ENV=test`. The tests that open the tab clear them for the dev server and set `devtools.disableAuthorization`.

## Testing on Nitro v3

Nuxt 4 builds with Nitro v2 by default. To build and test with Nitro v3, the way the second CI leg does, add the `nitro` package without committing the change:

```bash
pnpm add -D -w nitro@latest
NITRO_MAJOR=3 pnpm test
```

## Commits

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org). Keep a pull request to one feature or fix when possible. Pull requests are rebase-merged when each commit stands on its own, and squash-merged otherwise.

## Documentation

The documentation site lives in `docs/`, built with [Docus](https://docus.dev) and deployed to [nuxt-tenancy.tberk.com](https://nuxt-tenancy.tberk.com) from `main`, with a preview for each pull request. It has its own dependencies, so install them separately:

```bash
cd docs
pnpm install

# Develop with hot reload
pnpm dev

# Build the static site into docs/.output/public
pnpm generate
```

Pages are Markdown files in `docs/content/`. A change to the module's behaviour or API belongs in the same pull request as its docs.

## Releasing

Run `pnpm test:release` to check the release test suite without cutting a release. Both the local release command and the tag workflow run the DevTools inspector first, so its dev server stops before other suites start the same fixture with different settings.

Releases are cut from an up-to-date `main` with:

```bash
pnpm release
```

It lints, tests and builds, then [changelogen](https://github.com/unjs/changelogen) picks the version from the conventional commits since the last tag, updates `package.json`, commits `chore(release): vX.Y.Z`, tags it and pushes. Before 1.0, a breaking change bumps the minor version and a feature or fix the patch version.

The changelogen patch reads Git’s `.mailmap` and links GitHub usernames from noreply addresses. To merge aliases or supply a missing username, add a mapping like `Full Name <username@users.noreply.github.com> <commit-email>`. The release command hides email addresses when no username is found. Preview the notes with `pnpm exec changelogen --hideAuthorEmail`.

The tag starts the release workflow, which tests and builds again. It generates the [GitHub release notes](https://github.com/tberk/nuxt-tenancy/releases) from the commits since the previous tag, excluding the version bump. The changelog exists only on the runner.

The workflow stages the package on npm with [trusted publishing](https://docs.npmjs.com/trusted-publishers), so no npm token is stored and the package carries provenance, then creates the GitHub release. A staged version goes live only when a maintainer approves it on npmjs.com, under the package's Staged Packages tab, with two-factor authentication.
