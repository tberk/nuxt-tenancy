import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { defineVitestProject } from '@nuxt/test-utils/config'

// The suite imports the public test helpers by their package name, as apps do,
// from the source instead of a build.
const alias = {
  'nuxt-tenancy/test-utils/e2e': fileURLToPath(new URL('./src/runtime/test-utils/e2e', import.meta.url)),
  'nuxt-tenancy/test-utils/runtime': fileURLToPath(new URL('./src/runtime/test-utils/runtime', import.meta.url)),
}

// These builder probes replace the module's middleware. Run them on demand
// via `pnpm test:prototypes`. The same-host lookup race also runs against the
// module's own middleware in test/env.test.ts.
const unmigratedPrototypes = [
  'test/prototype-nested.test.ts',
  'test/prototype-primary.test.ts',
  'test/prototype-site-config.test.ts',
  'test/prototype-sitemap.test.ts',
]

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['test/unit/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'e2e',
          include: ['test/*.test.ts'],
          exclude: process.env.NUXT_TENANCY_PROTOTYPES ? [] : unmigratedPrototypes,
          // e2e suites build a Nuxt app, which can take a while on a cold CI runner.
          hookTimeout: 180_000,
          testTimeout: 30_000,
        },
      },
      // Component tests in Vitest's `nuxt` environment, with the app in
      // test/fixtures/runtime.
      await defineVitestProject({
        resolve: { alias },
        test: {
          name: 'nuxt',
          include: ['test/nuxt/**/*.test.ts'],
          environment: 'nuxt',
          environmentOptions: {
            nuxt: {
              rootDir: fileURLToPath(new URL('./test/fixtures/runtime', import.meta.url)),
              domEnvironment: 'happy-dom',
            },
          },
        },
      }),
    ],
  },
})
