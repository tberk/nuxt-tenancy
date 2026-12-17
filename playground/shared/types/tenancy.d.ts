// Types for the tenant data in nuxt.config.ts.
declare module '#tenancy' {
  interface TenantPublicData {
    name: string
    /** The brand color, applied as the `--brand` CSS variable in app.vue. */
    color: string
  }
  interface TenantPrivateData {
    plan: 'free' | 'pro'
  }
}

export {}
