import type { PublicTenant } from 'nuxt-tenancy'

const tenant: PublicTenant | null = useTenant().value
tenant?.public.name.toUpperCase()
useRequiredTenant().public.color?.toLowerCase()
// @ts-expect-error the app sees only id and public
void useRequiredTenant().private
// @ts-expect-error site metadata is not part of useTenant
void useTenant().value?.site
// @ts-expect-error name is a string
useRequiredTenant().public.name.toFixed()
