// Records the `tenancy:resolved` app hook, which runs after this plugin is set
// up: on the server in the page, in the browser on `window`.
export default defineNuxtPlugin((nuxtApp) => {
  const calls = useState<string[]>('hook-calls', () => [])
  nuxtApp.hook('tenancy:resolved', ({ tenant, tenancy }) => {
    const call = `${tenancy?.state}:${tenant?.id ?? ''}`
    if (import.meta.server)
      calls.value.push(`server:${call}`)
    else
      ((window as { hookCalls?: string[] }).hookCalls ??= []).push(`client:${call}`)
  })
})
