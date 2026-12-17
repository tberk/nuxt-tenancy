// @ts-check
import { createConfigForNuxt } from '@nuxt/eslint-config/flat'

// Run `npx @eslint/config-inspector` to inspect the resolved config interactively
export default createConfigForNuxt({
  features: {
    // Rules for module authors
    tooling: true,
    // Rules for formatting
    stylistic: true,
  },
  dirs: {
    src: [
      './playground',
    ],
    // Playground and fixture pages are named after their routes.
    pages: [
      './playground/pages',
      './test/fixtures/basic/pages',
      './test/fixtures/site-config/pages',
      './test/fixtures/seo/pages',
      './test/fixtures/fixed-base/pages',
      './test/fixtures/lookup-order/pages',
      './test/fixtures/i18n/pages',
      './test/fixtures/context/pages',
      './test/fixtures/override/pages',
      './test/fixtures/devtools/pages',
      './test/fixtures/scope/pages',
      './test/fixtures/rules/pages',
      './test/fixtures/rendering/pages',
      './test/fixtures/primary/pages',
      './test/fixtures/scope-prerender/pages',
    ],
  },
})
  .append(
    {
      // Docus finds social image templates by these single-word names.
      files: ['docs/app/components/OgImage/**'],
      rules: { 'vue/multi-word-component-names': 'off' },
    },
    {
      // Nuxt finds the error page by this name.
      files: ['playground/error.vue', 'test/fixtures/*/error.vue'],
      rules: { 'vue/multi-word-component-names': 'off' },
    },
  )
