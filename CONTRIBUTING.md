# Contributing

## Setup

Use Node.js 24.x (24.15.0 or later) to match CI. See [package.json](./package.json) for all supported Node.js versions and the pinned pnpm version.

```bash
pnpm install
pnpm dev:prepare
pnpm dev
```

Open [the apex](http://localhost:3000) or a tenant such as [Acme](http://acme.localhost:3000) or [Globex](http://globex.localhost:3000). No hosts file edits are needed.

The playground rebuilds the DevTools tab when you edit `client/`. Reload the tab to see changes. Use `pnpm client:build` to build it separately.

## Testing

Install Chromium once for browser tests with `pnpm exec playwright-core install chromium`. The direct HTTPS test uses the `openssl` command to generate a temporary local certificate.

```bash
pnpm lint
pnpm test:types
pnpm test
```

Use `pnpm test:watch` during development. To run one Vitest project, use `pnpm test --project unit` for unit tests, `pnpm test --project e2e` for integration tests, or `pnpm test --project nuxt` for component tests. Run the three remaining 0.7 builder qualification probes separately with `pnpm test:prototypes`. The weekly update workflow runs them on both builders. They are excluded from PR and release checks.

[CI](./.github/workflows/ci.yml) tests the minimum and current Nuxt 4 releases with Nitro v2 and v3 on Node. Both Nuxt versions are currently 4.7.1. The frozen lockfile supplies both builders. The basic fixture and playground check the versions used in the production build.

Nuxt 4 uses Nitro v2 by default. To reproduce the pinned v3 job, run these commands from the repository root in a disposable checkout. The script temporarily declares the locked `nitro` package in the root `package.json` and links it into `node_modules`.

```bash
pnpm install --frozen-lockfile
source .github/nitro-v3/enable.sh
pnpm dev:prepare
pnpm test:release
```

[Update tracking](./.github/workflows/track.yml) runs weekly and on demand. When updating CI, change the lockfile and the expected versions in the matrix together. Keep 4.7.1 as a separate pinned install once the current Nuxt 4 release moves ahead.

## Pull requests

Use [Conventional Commits](https://www.conventionalcommits.org) and keep each pull request focused on one change. Include tests and update `docs/content/` when behaviour or APIs change.

The [docs](https://nuxt-tenancy.tberk.com) have their own dependencies. In `docs/`, run `pnpm install`, then `pnpm dev` to preview or `pnpm generate` to build the static site.

## Releasing

Run `pnpm test:release` to check the release suite without publishing. Preview the notes with `pnpm exec changelogen --hideAuthorEmail`. Use [`.mailmap`](./.mailmap) to match contributor aliases to GitHub usernames.

From a clean, up-to-date `main`, `pnpm release` lints, tests and builds, then commits the version bump, tags it and pushes. Before 1.0, breaking changes bump the minor version and features and fixes bump the patch version.

The tag workflow creates the [GitHub release](https://github.com/tberk/nuxt-tenancy/releases) and stages the package on npm. A maintainer must approve it under **Staged Packages** on npmjs.com before it goes live.
