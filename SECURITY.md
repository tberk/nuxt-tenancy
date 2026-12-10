# Security policy

Nuxt Tenancy decides which tenant a request belongs to, so a bug in it can show one tenant what belongs to another. Reports are taken seriously and handled in private until a fix is released.

## Supported versions

Before 1.0, only the latest minor version gets security fixes. From 1.0 on, this table will list the supported major versions.

| Version | Supported |
| --- | --- |
| 0.5.x | Yes |
| Older | No |

A fix is released as a patch version. The module supports Nuxt 4.7.1 and later, so run a supported Nuxt version as well.

## Reporting a vulnerability

Do not open a public issue for a security problem. Report it in private with GitHub's [private vulnerability reporting](https://github.com/tberk/nuxt-tenancy/security/advisories/new): on the repository's **Security** tab, choose **Report a vulnerability**.

A good report has:

- The versions of `nuxt-tenancy`, Nuxt and Nitro, and the hosting platform if it matters.
- The `tenancy` options and the route rules involved.
- The requests that show the problem, with their `Host` and forwarding headers, or a small reproduction.
- What a tenant, the apex or an outside host gets that it should not.

You can expect a first answer within five working days. Once the report is confirmed, a fix is prepared in a private fork, released, and published as a security advisory that credits you, unless you prefer to stay unnamed. Please keep the details private until the advisory is out.

## What counts

Problems in the module itself, such as:

- A request resolved to the wrong tenant, or an unknown host that is served as a tenant or as the apex.
- A cached page, API response or stored value of one tenant served to another.
- Server-only tenant data in the page payload or in a response of the module.
- A page or server route answered outside its [scope](https://nuxt-tenancy.tberk.com/guide/route-scoping).
- `tenantFetch` or `runWithTenant` running as a tenant other than the one given.

## What does not

The module tells your app who the tenant is. What the app does with it is the app's own: queries without a tenant filter, session cookies shared across a root domain, and trusting `X-Forwarded-Host` without a proxy that sets it are covered in the [recipes](https://nuxt-tenancy.tberk.com/recipes/data-isolation) and the [proxy guide](https://nuxt-tenancy.tberk.com/guide/proxies), and are not vulnerabilities of the module. If the docs led you into one of them, that is worth a normal issue.

Problems in Nuxt, Nitro or another module belong with that project. For Nuxt, see its [security policy](https://github.com/nuxt/nuxt/security/policy).
