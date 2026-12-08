// Types for the tenant data in nuxt.config.ts.
declare module '#tenancy' {
  interface TenantPublicData {
    name: string
  }
  interface TenantData {
    plan: 'free' | 'pro'
  }
}

export {}
