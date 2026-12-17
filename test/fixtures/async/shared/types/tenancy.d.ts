declare module '#tenancy' {
  interface TenantPublicData {
    name?: string
  }
  interface TenantPrivateData {
    secret?: string
  }
}

export {}
