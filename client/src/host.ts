import { onScopeDispose, shallowRef } from 'vue'
import type { ShallowRef } from 'vue'
import { DEVTOOLS_GLOBAL, DEVTOOLS_VERSION } from '../../src/runtime/shared/devtools'
import type { DevtoolsHost, DevtoolsSnapshot } from '../../src/runtime/shared/devtools'

/**
 * Why the tab has no snapshot: it was opened outside DevTools, the app's
 * window is on another origin, or the app has no or another version of the
 * snapshot plugin.
 */
export type HostProblem = 'no-parent' | 'cross-origin' | 'no-host' | 'version'

export interface HostConnection {
  snapshot: ShallowRef<DevtoolsSnapshot | null>
  problem: ShallowRef<HostProblem | null>
}

/** Finds the snapshot of the app that DevTools runs in: the parent of the tab's iframe. */
export function findHost(parent: Window | null = window.parent): DevtoolsHost | HostProblem {
  if (!parent || parent === window)
    return 'no-parent'
  let host: unknown
  try {
    host = (parent as unknown as Record<string, unknown>)[DEVTOOLS_GLOBAL]
  }
  catch {
    // A window of another origin throws on any property.
    return 'cross-origin'
  }
  if (!host || typeof host !== 'object')
    return 'no-host'
  if ((host as DevtoolsHost).version !== DEVTOOLS_VERSION)
    return 'version'
  return host as DevtoolsHost
}

/** The app's snapshot, kept up to date while the component lives. */
export function useHost(parent?: Window | null): HostConnection {
  const snapshot = shallowRef<DevtoolsSnapshot | null>(null)
  const problem = shallowRef<HostProblem | null>(null)
  const host = findHost(parent)
  if (typeof host === 'string') {
    problem.value = host
    return { snapshot, problem }
  }
  snapshot.value = host.snapshot()
  const stop = host.subscribe((value) => {
    snapshot.value = value
  })
  // The app keeps running when the tab closes, so its listener must go.
  window.addEventListener('pagehide', stop, { once: true })
  onScopeDispose(stop)
  return { snapshot, problem }
}
