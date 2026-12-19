// The default routes in @nuxtjs/sitemap 9.4.0, including its development
// handlers and the whole named child namespace.
export const sitemapRoutes = ['/sitemap.xml', '/sitemap_index.xml', '/__sitemap__/**']

export function isSitemapPath(path: string) {
  return /^\/(?:sitemap(?:_index)?\.xml\/*$|__sitemap__(?:\/|$))/i.test(path)
}

// Sitemap 9.4.0 exposes only these two dynamic settings. Check the same
// shape during setup and after Nitro applies deployment overrides.
export function safeSitemapRuntime(value: unknown, dev: boolean) {
  const config = value as { cacheMaxAgeSeconds?: unknown, debug?: unknown } | undefined
  return config?.cacheMaxAgeSeconds === (dev ? 0 : false) && config.debug === false
    && Object.keys(config).every(key => key === 'cacheMaxAgeSeconds' || key === 'debug')
}
