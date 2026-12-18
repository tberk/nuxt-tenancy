import type { RequestEvent } from 'nuxt/schema'

export type TenantSource = 'static' | 'lookup' | 'wildcard'

/** Options for `nuxt-tenancy`, set under the `tenancy` key in `nuxt.config`. */
export type ModuleOptions = CommonOptions & (
  | {
    /** Configured tenants. Put browser-safe data under public and server-only data under private. */
    tenants?: readonly TenantDefinition[]
    wildcardSubdomains?: false
  }
  | (Empty extends TenantFields ? {
    /** Wildcard tenants have no application data. */
    wildcardSubdomains: true
    rootDomains: readonly [string, ...string[]]
    tenants?: never
  } : never)
)

interface CommonOptions {
  /**
   * A root is the apex unless registered as an exact tenant domain.
   * Each relative tenant address expands under every root. A root alone
   * supplies no tenants.
   *
   * @example ['example.com', 'localhost']
   */
  rootDomains?: readonly string[]

  /**
   * Take the host from the `X-Forwarded-Host` header when it is present, as a
   * reverse proxy or CDN sends it. Clients can set this header too, so enable
   * it only behind a proxy that sets or overwrites it. When the header lists
   * several hosts, the last one, added by the nearest proxy, is used.
   *
   * @default false
   */
  trustForwardedHost?: boolean

  /**
   * Preserve the public HTTP or HTTPS scheme on internal calls and cached
   * routes behind a proxy that overwrites `X-Forwarded-Proto`.
   *
   * @default false
   */
  trustForwardedProto?: boolean

  /**
   * Subdomains of the root domains that are the apex, not tenants, such as
   * `www` for `www.example.com`. They skip lookup. `getTenancy(event)` reports the label as `subdomain`.
   * Set to `[]` before assigning `www` to a tenant.
   *
   * @default ['www']
   */
  apexSubdomains?: string[]

  /**
   * Subdomains of the root domains that are never tenants, such as `app` or
   * `admin` for a dashboard. They resolve as `reserved` with the label as
   * `subdomain` and skip lookup.
   *
   * @example ['app', 'admin', 'api']
   * @default []
   */
  reservedSubdomains?: string[]

  /**
   * Paths relative to `app.baseURL` that skip tenant resolution and host
   * validation, such as health checks. Each entry also covers its children.
   * Excluded events have no tenant or tenancy. Keep scoped routes and
   * /__tenancy outside exclusions. Rebuild to add one.
   *
   * @example ['/healthz']
   */
  ignorePaths?: string[]

  /**
   * What happens to a request whose host is unrecognized.
   *
   * - `'404'`: return a no-store 404 before application middleware.
   * - `'continue'`: allow valid unmatched hosts on unscoped or `any` routes.
   *   Malformed hosts always receive a 404.
   *
   * @default '404'
   */
  unknownHost?: UnknownHostMode

  /**
   * Set the site config of `nuxt-site-config` (part of Nuxt SEO) per request
   * from the tenant: its `url` becomes the origin the tenant was requested on,
   * and the tenant's `site` field is applied on top. On the apex, its aliases
   * and reserved subdomains, the resolved host supplies the fallback URL.
   * Does nothing when `nuxt-site-config` is not installed.
   *
   * @default true
   */
  siteConfig?: boolean

  /**
   * How cached routes are kept apart per tenant. Applied at build time, so it
   * cannot be overridden by environment variables.
   */
  cache?: TenancyCacheOptions

  /**
   * In `nuxt dev`, let the browser resolve requests as if they came from
   * another host through the `/__tenancy/override` endpoint. A production
   * build never has the override. Set this at build time.
   *
   * @default true
   */
  devOverride?: boolean
}

/** Cache options for `nuxt-tenancy`. */
export interface TenancyCacheOptions {
  /**
   * Add `host` to `cache.varies` of every route rule that caches (`cache` or
   * `swr`), so each host gets its own cache entry, and send `Vary: host` with
   * those responses. Turn it off only when every cached route is the same for
   * all tenants, or sets its own cache key.
   *
   * Also turns off the sitemap cache of `@nuxtjs/sitemap`, which is keyed by
   * headers that do not tell tenants apart.
   *
   * @default true
   */
  varyByHost?: boolean
}

/** How requests from an unknown host are handled. */
export type UnknownHostMode = '404' | 'continue'

/**
 * Tenant data that reaches the browser, under `tenant.public`. Empty by
 * default: declare your fields by augmenting the interface.
 *
 * @example
 * ```ts
 * declare module '#tenancy' {
 *   interface TenantPublicData {
 *     name: string
 *   }
 * }
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface TenantPublicData {}

/**
 * Server-only tenant data under `tenant.private`.
 * Never serialised into the page payload. Empty by default: declare your
 * fields by augmenting the interface.
 *
 * @example
 * ```ts
 * declare module '#tenancy' {
 *   interface TenantPrivateData {
 *     plan: 'free' | 'pro'
 *   }
 * }
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface TenantPrivateData {}

/**
 * Site config of a tenant, in its `site` field. With `nuxt-site-config`
 * installed, it is applied to every request of the tenant, so Nuxt SEO
 * modules (sitemap, robots, schema.org, OG images) work per tenant. Takes any
 * site config key, also your own.
 *
 * Site config is sent to the browser, so keep secrets out of it.
 */
export interface TenantSiteConfig {
  /**
   * The canonical origin of the tenant, such as `https://acme.io`. Defaults to
   * the origin the tenant was requested on. Set it when a tenant is served on several hosts.
   */
  url?: string
  /** The name of the tenant's site. */
  name?: string
  /** The description of the tenant's site. */
  description?: string
  /** The default locale of the tenant's site, such as `en` or `de-DE`. */
  defaultLocale?: string
  /**
   * Set to `false` to keep the tenant's site out of search engines. `true` is
   * ignored: a tenant cannot make a site indexable that is not, such as a
   * preview deployment.
   */
  indexable?: boolean
  /** Whether the tenant's URLs end with a slash. */
  trailingSlash?: boolean
  [key: string]: unknown
}

/** An exact hostname or one label relative to the configured roots. */
export type TenantAddress
  = | { domain: string, subdomain?: never }
    | { subdomain: string, domain?: never }

export type TenantAddresses = readonly [TenantAddress, ...TenantAddress[]]

/** The only tenant fields exposed by useTenant(). */
export interface PublicTenant {
  readonly id: string
  readonly public: Readonly<TenantPublicData>
}

/** Server snapshot. Both data containers are always present. */
export interface Tenant extends Readonly<PublicTenant> {
  readonly public: Readonly<TenantPublicData>
  readonly private: Readonly<TenantPrivateData>
  readonly site?: Readonly<TenantSiteConfig>
  readonly primary?: Readonly<TenantAddress>
}

type Empty = Record<never, never>

// Each container is optional exactly when an empty object satisfies its
// augmentation. Check the two independently so mocks need only public data.
type DataField<Key extends string, Data> = Empty extends Data
  ? { [K in Key]?: Data & object }
  : { [K in Key]: Data }

export type PublicFields = DataField<'public', TenantPublicData>

type TenantFields = PublicFields & DataField<'private', TenantPrivateData>

type TenantInput = { id: string, site?: TenantSiteConfig } & TenantFields
type ConfiguredTenantInput = TenantInput & { addresses?: TenantAddresses, primary?: never }
export type LookupTenantInput = TenantInput & { primary?: TenantAddress, addresses?: never }

/** A record passed to a job or URL helper, from config or a lookup. */
export type TenantRecordInput = ConfiguredTenantInput | LookupTenantInput

export type BareTenantId<Fields = TenantFields> = Empty extends Fields ? string : never

/** A configured tenant. Only data-free definitions can use ID shorthand. */
export type TenantDefinition = BareTenantId | ConfiguredTenantInput

export interface ConfiguredTenant extends Omit<Tenant, 'primary'> {
  addresses: TenantAddresses
}

export type StaticTenant = Readonly<Tenant & { primary: TenantAddress }>

export interface TenantIndex {
  byId: ReadonlyMap<string, StaticTenant>
  byHost: ReadonlyMap<string, { tenant: StaticTenant, address: TenantAddress }>
  list: readonly Readonly<Tenant>[] | null
}

/** Validated options with normalised hosts and a compiled tenant index. */
export interface ResolvedTenancyOptions {
  rootDomains: string[]
  wildcardSubdomains: boolean
  /** Serializable records in declaration order. */
  tenants: ConfiguredTenant[] | null
  /** Compiled separately at build time and on the server. */
  index: TenantIndex
  ignorePaths: string[]
  unknownHost: UnknownHostMode
  trustForwardedHost: boolean
  trustForwardedProto: boolean
  siteConfig: boolean
  apexSubdomains: string[]
  reservedSubdomains: string[]
}

/** Public outcome of a participating event. The matched address never lists sibling aliases. */
export type Tenancy = Readonly<{
  /** Longest matching root, omitted outside configured roots. */
  rootDomain?: string
  /** Present exactly one label below the root. */
  subdomain?: string
  /** In development, the real host before simulation. */
  overridden?: TenancyOverridden
} & (
  | {
    state: 'tenant'
    tenantId: string
    host: string
    source: TenantSource
    address: Readonly<TenantAddress>
    /** Null when a relative primary has no unambiguous root. */
    isPrimary: boolean | null
  }
  | {
    state: 'apex'
    tenantId: null
    host: string
    rootDomain: string
  }
  | {
    state: 'reserved'
    tenantId: null
    host: string
    rootDomain: string
    subdomain: string
  }
  | {
    state: 'unknown'
    tenantId: null
    host: string | null
    reason: 'malformed-host' | 'no-match'
  }
)>

export interface TenancyOverridden {
  readonly host: string
}

/**
 * Which requests a route is served to, as the `tenancy` route rule sets it:
 *
 * - `'tenant'`: only requests that resolved to a tenant.
 * - `'apex'`: only the root domains and their `apexSubdomains`.
 * - `'any'`: every request, which is also what a route with no rule gets. Use
 *   it to open a route below a pattern that has a scope.
 *
 * A request outside the scope gets a 404.
 */
export type TenancyScope = 'tenant' | 'apex' | 'any'

/** What the app knows about the request's tenant, as `useState` carries it. */
export interface TenancyState {
  /** The public part of the tenant, or `null` when there is none. */
  readonly tenant: PublicTenant | null
  /** How the host resolved. Skipped paths have no state. */
  readonly tenancy: Tenancy
}

/** What the tenancy endpoint answers: the state, and the tenant's site config. */
export interface TenancyResponse extends TenancyState {
  /** The request's resolved site config, with `nuxt-site-config` and a tenant. */
  site?: Record<string, unknown>
}

/** An admitted request, before application server middleware and route caching. */
export interface TenancyResolvedContext {
  event: RequestEvent
  /** The request's tenant, or `null` on apex and reserved hosts. */
  tenant: Readonly<Tenant> | null
  /** How the request resolved: its `state` is `tenant`, `apex` or `reserved`. */
  tenancy: Extract<Tenancy, { state: 'tenant' | 'apex' | 'reserved' }>
}

/** An unknown host, including malformed hosts and requests about to be denied. */
export interface TenancyUnknownContext {
  event: RequestEvent
  /** Why the host has no tenant, in `reason`. */
  tenancy: Extract<Tenancy, { state: 'unknown' }>
}
