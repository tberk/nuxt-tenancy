/** A built-in synchronous resolver, tried in the order given. */
export type TenancyResolver = 'customDomain' | 'subdomain'

/** Options for `nuxt-tenancy`, set under the `tenancy` key in `nuxt.config`. */
export interface ModuleOptions {
  /**
   * Domains the app is served from. A request to one of them is the apex,
   * which has no tenant; a request to a subdomain of one of them can resolve a
   * tenant with the `subdomain` resolver.
   *
   * @example ['example.com', 'localhost']
   */
  rootDomains?: string[]

  /**
   * Resolvers to try, in order. The first one that finds a tenant wins.
   *
   * @default ['customDomain', 'subdomain']
   */
  resolvers?: TenancyResolver[]

  /**
   * Hosts mapped to tenant ids, tried by the `customDomain` resolver. Map a
   * root domain here to make its apex a tenant.
   *
   * @example { 'acme.io': 'acme' }
   */
  customDomains?: Record<string, string>

  /**
   * Known tenant ids. When set, the `subdomain` resolver only accepts these,
   * and any other subdomain is an unknown host. When left out, any
   * single-label subdomain of a root domain is a tenant.
   */
  tenants?: string[]

  /**
   * Paths that skip tenant resolution and host validation, such as health
   * checks. Each entry also covers the paths below it.
   *
   * @example ['/healthz']
   */
  ignorePaths?: string[]
}

/** Options after validation: hosts normalised and lists deduplicated. */
export interface ResolvedTenancyOptions {
  rootDomains: string[]
  resolvers: TenancyResolver[]
  customDomains: Record<string, string>
  tenants: string[] | null
  ignorePaths: string[]
}

/** The outcome of resolving a host. */
export type TenantResolution
  = | {
    state: 'tenant'
    /** The tenant id. */
    tenant: string
    /** The normalised host. */
    host: string
    /** The resolver that found the tenant. */
    resolver: TenancyResolver
  }
  | {
    state: 'apex'
    tenant: null
    host: string
    /** The root domain the host matched. */
    rootDomain: string
  }
  | {
    state: 'unknown'
    tenant: null
    /** The normalised host, or `null` when the host was missing or malformed. */
    host: string | null
    reason: 'malformed-host' | 'no-match'
  }
