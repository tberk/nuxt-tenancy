import { onScopeDispose, shallowRef } from 'vue'
import type { ShallowRef } from 'vue'
import { DEVTOOLS_EVENT, DEVTOOLS_GLOBAL, DEVTOOLS_VERSION } from '../../src/runtime/shared/devtools'
import type { DevtoolsHost, DevtoolsSnapshot } from '../../src/runtime/shared/devtools'

/**
 * Why the tab has no snapshot: it was opened outside DevTools, the app's
 * window is on another origin, or the app has no or another version of the
 * snapshot plugin.
 */
export type HostProblem = 'no-parent' | 'cross-origin' | 'no-host' | 'version'

export interface HostConnection {
  /** The app's snapshot, or `null` while there is none. */
  snapshot: ShallowRef<DevtoolsSnapshot | null>
  /** Why there is no snapshot, or `null` with one and while the app is given time to publish it. */
  problem: ShallowRef<HostProblem | null>
}

/**
 * How long the app gets to publish its snapshot before the tab reports that
 * it has none. DevTools can restore the tab while the page still loads.
 */
export const HOST_GRACE = 2000

/**
 * The windows the app can be in: the parent of the tab's iframe, which is the
 * app's page with DevTools embedded in it, and the window that opened that
 * parent, for DevTools in a window of its own.
 */
function getAppWindows(parent: Window): Window[] {
  const windows = [parent]
  try {
    const opener = parent.opener as Window | null
    if (opener && opener !== parent)
      windows.push(opener)
  }
  catch {
    // A parent of another origin throws on any property.
  }
  return windows
}

function readHost(target: Window): DevtoolsHost | HostProblem {
  let host: unknown
  try {
    host = (target as unknown as Record<string, unknown>)[DEVTOOLS_GLOBAL]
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

/**
 * Finds the snapshot of the app that DevTools runs in, from the parent of the
 * tab's iframe. Without one, the problem is that of the parent.
 */
export function findHost(parent: Window | null = window.parent): DevtoolsHost | HostProblem {
  if (!parent || parent === window)
    return 'no-parent'
  let problem: HostProblem | undefined
  for (const target of getAppWindows(parent)) {
    const host = readHost(target)
    if (typeof host !== 'string')
      return host
    problem ??= host
  }
  return problem!
}

/**
 * The app's snapshot, kept up to date while the component lives. A tab that
 * loaded before the app published its snapshot takes it once it is there.
 */
export function useHost(parent: Window | null = window.parent): HostConnection {
  const snapshot = shallowRef<DevtoolsSnapshot | null>(null)
  const problem = shallowRef<HostProblem | null>(null)
  const cleanups: (() => void)[] = []
  const stop = () => {
    for (const cleanup of cleanups.splice(0))
      cleanup()
  }

  /** Whether the search is over: the app is found, or cannot be. */
  function connect(): boolean {
    const host = findHost(parent)
    if (host === 'no-host')
      return false
    // The wait is over, if there was one.
    stop()
    if (typeof host === 'string') {
      problem.value = host
      return true
    }
    problem.value = null
    snapshot.value = host.snapshot()
    cleanups.push(host.subscribe((value) => {
      snapshot.value = value
    }))
    return true
  }

  if (!connect() && parent) {
    const timer = setTimeout(() => {
      problem.value = 'no-host'
    }, HOST_GRACE)
    cleanups.push(() => clearTimeout(timer))
    // The app says so when it publishes, however late.
    const retry = () => {
      connect()
    }
    for (const target of getAppWindows(parent)) {
      try {
        target.addEventListener(DEVTOOLS_EVENT, retry)
        cleanups.push(() => target.removeEventListener(DEVTOOLS_EVENT, retry))
      }
      catch {
        // A window of another origin takes no listener, and is not the app.
      }
    }
  }

  // The app keeps running when the tab closes, so its listeners must go.
  window.addEventListener('pagehide', stop, { once: true })
  onScopeDispose(stop)
  return { snapshot, problem }
}

/**
 * The window the app is open in, which a switch of tenant navigates: the
 * window that holds the snapshot, or the top window when none does, as on a
 * host whose pages are all a 404.
 */
export function getAppWindow(parent: Window | null = window.parent): Window {
  if (parent && parent !== window) {
    for (const target of getAppWindows(parent)) {
      if (typeof readHost(target) !== 'string')
        return target
    }
  }
  return window.top ?? window
}
