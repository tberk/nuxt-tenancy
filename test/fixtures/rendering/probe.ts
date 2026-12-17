// Record immediately, outside Vue state. Even discarded renders count.
export function setupProbe(name: string) {
  if (import.meta.server)
    useRequestEvent()!.context.recordSetup(name)
  else {
    const browser = window as Window & { setups?: string[] }
    browser.setups ??= []
    browser.setups.push(name)
  }
  return useTenant().value?.public.name ?? (useTenancy().value?.state ?? 'empty')
}
