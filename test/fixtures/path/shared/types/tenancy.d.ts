declare module '#tenancy' {
  interface TenantPublicData {
    name?: string
    color?: string
  }
  interface TenantPrivateData {
    secret?: string
  }
}

export {}
