declare module '#tenancy' {
  interface TenantPublicData {
    name: string
    color?: string
  }
  interface TenantPrivateData {
    plan: 'free' | 'pro'
  }
}

export {}
