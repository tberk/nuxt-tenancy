import type { RequestEvent } from 'nuxt/schema'

/**
 * A resolver, tried in the order given:
 *
 * - `customDomain`: matches an exact domain in a tenant’s addresses.
 * - `subdomain`: matches a configured label or an explicit wildcard.
 * - `header`: reads the tenant id from the `tenantHeader` request header.
 *   Clients can set any header, so enable it only behind a proxy that
 *   overwrites it.
 * - `lookup`: calls the resolver in `server/tenancy.ts`, such as a database
 *   or API lookup.
 * - `path`: takes the first path segment on a root domain, such as `acme` in
 *   `example.com/acme/pricing`, when it is in `tenants` or, without a
 *   `tenants` list, when the resolver in `server/tenancy.ts` knows it. The
 *   app sees the path without the prefix.
 */
export type TenantResolverName = 'customDomain' | 'subdomain' | 'header' | 'lookup' | 'path'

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
   * Resolvers to try, in order. The first one that finds a tenant wins.
   *
   * @default ['customDomain', 'subdomain'], followed by 'lookup' when the app
   * has a `server/tenancy.ts` file
   */
  resolvers?: TenantResolverName[]

  /**
   * The request header the `header` resolver reads the tenant id from. Only
   * used when `resolvers` lists `header`.
   *
   * @default 'x-tenant-id'
   */
  tenantHeader?: string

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
   * `www` for `www.example.com`. They are never sent to the `subdomain` or
   * `lookup` resolver, and the `path` resolver works on them as on the root
   * domain. `getTenancy(event)` reports the label as `subdomain`. Set to `[]`
   * to make `www` a tenant like any other subdomain.
   *
   * @default ['www']
   */
  apexSubdomains?: string[]

  /**
   * Subdomains of the root domains that are never tenants, such as `app` or
   * `admin` for a dashboard. They resolve to the apex with the label as
   * `subdomain`, are never sent to the `subdomain` or `lookup` resolver, and
   * the `path` resolver does not run on them.
   *
   * @example ['app', 'admin', 'api']
   * @default []
   */
  reservedSubdomains?: string[]

  /**
   * Redirect a tenant's page requests to its primary host: when the tenant
   * has `site.url` and the request was made to another of its hosts, answer
   * with a redirect to the same path on the host of `site.url`. Only for `GET`
   * and `HEAD` requests that accept HTML, and only when that host resolves to
   * the same tenant. Tenants found by the `header` or `path` resolver are never
   * redirected.
   *
   * `true` answers with a temporary 302, which browsers do not keep, so a
   * tenant's `site.url` can change later. Pass `301` or `308` for a permanent
   * redirect once the hosts are settled: browsers keep those for good.
   *
   * @default false
   */
  redirectToPrimaryHost?: boolean | PrimaryHostRedirectStatus

  /**
   * Paths that skip tenant resolution and host validation, such as health
   * checks. Each entry also covers the paths below it.
   *
   * @example ['/healthz']
   */
  ignorePaths?: string[]

  /**
   * What happens to a request whose host is neither a tenant nor the apex.
   *
   * - `'404'`: respond with a 404 before any route or page runs.
   * - `'continue'`: let the request through with no tenant. The app reads the
   *   `unknown` state from `getTenancy(event)` and decides what to show.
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
   * another host, or with another value of the tenant header, through the
   * `/__tenancy/override` endpoint. Tenants on custom domains, tenants only
   * the lookup resolver knows and tenants of the `header` resolver then open
   * on `localhost`. A production build never has the override. Applied at
   * build time, so it cannot be overridden by environment variables.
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
   * the origin the tenant was requested on, or with the `header` resolver to
   * the URL of the site. Set it when a tenant is served on several hosts.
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
  id: string
  public: TenantPublicData
}

/** Server snapshot. Both data containers are always present. */
export interface Tenant extends PublicTenant {
  private: TenantPrivateData
  site?: TenantSiteConfig
  primary?: TenantAddress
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

/** Options after validation: hosts normalised and lists deduplicated. */
export interface ResolvedTenancyOptions {
  rootDomains: string[]
  resolvers: TenantResolverName[]
  wildcardSubdomains: boolean
  /** Serializable records in declaration order. */
  tenants: ConfiguredTenant[] | null
  /** Compiled separately at build time and on the server. */
  index: TenantIndex
  ignorePaths: string[]
  unknownHost: UnknownHostMode
  tenantHeader: string
  trustForwardedHost: boolean
  trustForwardedProto: boolean
  siteConfig: boolean
  apexSubdomains: string[]
  reservedSubdomains: string[]
  /** The status of primary-host redirects, or `false` when they are off. */
  redirectToPrimaryHost: false | PrimaryHostRedirectStatus
}

/** The statuses that a primary-host redirect can answer with. */
export type PrimaryHostRedirectStatus = 301 | 302 | 307 | 308

/**
 * How the request's host resolved, as `getTenancy(event)` and `useTenancy()`
 * return it. `state` tells the three outcomes apart.
 */
export type Tenancy
  = | {
    state: 'tenant'
    /** The id of the tenant. `getTenant(event)` returns the tenant itself. */
    tenantId: string
    /** The normalised host. */
    host: string
    /** The resolver that found the tenant. */
    resolver: TenantResolverName
    /**
     * The root domain the host is, or is below, such as `example.com` for
     * `acme.example.com`. Left out for a host outside the root domains, such
     * as a custom domain.
     */
    rootDomain?: string
    /**
     * The single label under the root domain, such as `acme` for
     * `acme.example.com`. It can differ from the tenant ID.
     * Left out on the root domain itself, for a host more than one label
     * below it, and for a host outside the root domains.
     */
    subdomain?: string
    /**
     * The path prefix the tenant is served under, such as `/acme`. Only set
     * when the `path` resolver found the tenant. The app's routes, links and
     * requests are relative to it.
     */
    pathPrefix?: string
    /** Set in `nuxt dev` when the development override resolved the request. */
    overridden?: TenancyOverridden
  }
  | {
    state: 'apex'
    tenantId: null
    /** The normalised host. */
    host: string
    /** The root domain the host matched. */
    rootDomain: string
    /**
     * The label under the root domain, such as `www` or `app`, for a host in
     * `apexSubdomains` or `reservedSubdomains`. Left out on the root domain.
     */
    subdomain?: string
    /**
     * Set for a host in `reservedSubdomains`, such as `admin.example.com`. It
     * has no tenant, like the apex, but is not served the routes and pages
     * that are scoped to `'apex'`.
     */
    reserved?: true
    /** Set in `nuxt dev` when the development override resolved the request. */
    overridden?: TenancyOverridden
  }
  | {
    state: 'unknown'
    tenantId: null
    /** The normalised host, or `null` when the host was missing or malformed. */
    host: string | null
    /** The matching root domain, if any. */
    rootDomain?: string
    /** The single label under the root domain, if any. */
    subdomain?: string
    /** Why the host has no tenant: it is malformed, or no resolver matched it. */
    reason: 'malformed-host' | 'no-match'
    /** Set in `nuxt dev` when the development override resolved the request. */
    overridden?: TenancyOverridden
  }

/**
 * The mark of a resolution made by the development override, in `nuxt dev`:
 * the resolvers ran on the overridden host or tenant header, and `host` is
 * the one the request was made to.
 */
export interface TenancyOverridden {
  /** The host the request was made to, or `null` when it was malformed. */
  host: string | null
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
  tenant: PublicTenant | null
  /** How the host resolved, or `null` when resolution was skipped. */
  tenancy: Tenancy | null
}

/** What the tenancy endpoint answers: the state, and the tenant's site config. */
export interface TenancyResponse extends TenancyState {
  /** The request's resolved site config, with `nuxt-site-config` and a tenant. */
  site?: Record<string, unknown>
}

/** What the `tenancy:resolved` server hook is called with. */
export interface TenancyResolvedContext {
  event: RequestEvent
  /** The request's tenant, or `null` on the apex. */
  tenant: Readonly<Tenant> | null
  /** How the request resolved: its `state` is `tenant` or `apex`. */
  tenancy: Extract<Tenancy, { state: 'tenant' | 'apex' }>
}

/** What the `tenancy:unknown` server hook is called with. */
export interface TenancyUnknownContext {
  event: RequestEvent
  /** Why the host has no tenant, in `reason`. */
  tenancy: Extract<Tenancy, { state: 'unknown' }>
}
