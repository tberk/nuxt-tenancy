import { Console } from 'node:console'

// Nuxt captures global console output for development SSR logs.
const serverLog = new Console(process.stderr)

export function reportServerError(prefix: string, error: unknown): void {
  // Inspecting a thrown object can expose attached fields or run a formatter
  // that throws. Pass only strings to the logger.
  let detail = 'No error message available.'
  try {
    const message = error instanceof Error ? error.stack ?? error.message : error
    if (typeof message === 'string' && message)
      detail = message
  }
  catch {
    // Even reading the stack of an application error can throw.
  }
  serverLog.error(`[nuxt-tenancy] ${prefix}:`, detail)
}
