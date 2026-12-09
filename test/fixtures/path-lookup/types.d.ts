declare module '#tenancy' {
  interface TenantPublicData {
    name?: string
    color?: string
  }
  interface TenantData {
    secret?: string
  }
}

export {}
