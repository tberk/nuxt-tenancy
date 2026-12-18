// Record immediately, outside Vue state. Even discarded renders count.
export function setupProbe(name: string) {
  if (import.meta.server)
    useRequestEvent()!.context.recordSetup(name)
  else {
    const browser = window as Window & { setups?: string[] }
    browser.setups ??= []
    browser.setups.push(name)
    const site = useSiteConfig()
    document.body.dataset.site = [site.name, site.color].join('|')
  }
  return useTenant().value?.public.name ?? (useTenancy().value?.state ?? 'empty')
}
