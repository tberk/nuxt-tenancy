export default defineAppConfig({
  seo: {
    title: 'nuxt-tenancy',
    description: 'Request-level multi-tenancy for Nuxt: resolve a tenant once per request and use it on the server, in the app, in routing, in caching and in API calls.',
  },
  header: {
    title: 'nuxt-tenancy',
    logo: {
      favicon: '/favicon.svg',
    },
  },
  github: {
    url: 'https://github.com/tberk/nuxt-tenancy',
    branch: 'main',
    rootDir: 'docs',
  },
  socials: {
    npm: 'https://npmjs.com/package/nuxt-tenancy',
  },
  toc: {
    bottom: {
      title: 'Links',
      links: [
        {
          icon: 'i-simple-icons-npm',
          label: 'npm package',
          to: 'https://npmjs.com/package/nuxt-tenancy',
          target: '_blank',
        },
        {
          icon: 'i-lucide-scroll-text',
          label: 'Release notes',
          to: 'https://github.com/tberk/nuxt-tenancy/releases',
          target: '_blank',
        },
      ],
    },
  },
})
