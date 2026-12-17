# Security policy

[Report a vulnerability privately on GitHub](https://github.com/tberk/nuxt-tenancy/security/advisories/new). Please keep the details private until we publish an advisory.

Include the versions of `nuxt-tenancy`, Nuxt and Nitro, the relevant configuration and a small reproduction or sample requests with host and forwarding headers. Explain what you expected and what happened.

Expect a first response within five working days. We fix confirmed issues in private and credit you in the advisory unless you prefer to remain anonymous.

## Scope

Report issues such as incorrect tenant resolution, data leaking between tenants, exposed server-only data or routes served outside their scope. Your app handles database filtering, session cookies and proxy configuration. Report issues in [Nuxt](https://github.com/nuxt/nuxt/security/policy), Nitro or other dependencies to their maintainers.

## Supported versions

Before 1.0, only the latest minor release receives security fixes. We ship them as patch releases.
