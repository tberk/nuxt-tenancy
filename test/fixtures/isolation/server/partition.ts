import { defineEventHandler, getCookie } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import { deserializeOverride, OVERRIDE_COOKIE } from '../../../../src/runtime/shared/override'
import { openRouteCache } from '../../../../src/runtime/server/cache'
import { getOptions } from '../../../../src/runtime/server/options'
import { admit } from './admission'

// The later prototypes replace the installed middleware with their own
// admission. Give them the module's cache partition around it.
export async function partition(event: RequestEvent, authorize = admit) {
  const cache = openRouteCache(event, new URL(event.req.url), getOptions())
  const override = import.meta.dev ? deserializeOverride(getCookie(event, OVERRIDE_COOKIE)) : null
  const denied = await authorize(event, override)
  if (denied)
    return denied
  const { tenancy } = event.context
  if (tenancy)
    cache?.partition(tenancy)
  else
    cache?.exclude()
}

export default defineEventHandler(event => partition(event))
