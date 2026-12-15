import { onScopeDispose, ref, shallowRef } from 'vue'
import type { Ref, ShallowRef } from 'vue'
import { DEVTOOLS_VERSION } from '../../src/runtime/shared/devtools'
import type { DevtoolsRequestsResponse } from '../../src/runtime/shared/devtools'

/**
 * Why the view has no data: the dev server did not answer with its request
 * log, or it runs another version of the module than this tab.
 */
export type RequestsProblem = 'unreachable' | 'version'

export interface RequestsConnection {
  /** The last answer of the dev server, or `null` before the first. */
  data: ShallowRef<DevtoolsRequestsResponse | null>
  /** Why the last request gave no data, or `null` when it did. */
  problem: Ref<RequestsProblem | null>
  /** When `data` arrived, in milliseconds since the epoch. */
  updatedAt: Ref<number | null>
  /** While `true`, the dev server is not asked. */
  paused: Ref<boolean>
  /** Asks the dev server now, whether paused or not. */
  refresh: () => Promise<void>
}

export interface RequestsOptions {
  /** The endpoint. Next to the tab's own URL by default. */
  url?: string
  /** How long to wait after an answer before asking again, in milliseconds. */
  interval?: number
  fetch?: typeof fetch
  /** Whether the tab is on screen. The dev server is only asked while it is. */
  onScreen?: () => boolean
}

/** How often the view asks the dev server, in milliseconds. */
export const REQUESTS_INTERVAL = 2000

/**
 * The endpoint of the Requests view, which is one level above the tab's own
 * URL, `/__tenancy/devtools/`, below the app's base URL.
 */
export function getRequestsURL(base: string = document.baseURI): string {
  return new URL('../requests', base).href
}

/**
 * Whether the tab is on screen: its browser tab is the visible one, and
 * DevTools shows this tab's frame, not the one of another tab. `getFrame`
 * gives the frame the tab is in, in the app's page.
 */
export function isOnScreen(getFrame: () => Element | null = () => window.frameElement): boolean {
  if (document.visibilityState !== 'visible')
    return false
  try {
    const frame = getFrame()
    const style = frame?.ownerDocument.defaultView?.getComputedStyle(frame)
    // DevTools keeps the frames of its tabs loaded, and of all but the one
    // on screen it takes the pointer events and nearly all of the opacity.
    if (style && (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none' || (style.opacity !== '' && Number(style.opacity) < 0.01)))
      return false
  }
  catch {
    // The frame of a parent on another origin cannot be read.
  }
  return true
}

/**
 * The dev server's request log, asked for now and then again at an interval
 * while the component lives, the tab is on screen and the view is not paused.
 */
export function useRequests(options: RequestsOptions = {}): RequestsConnection {
  const { interval = REQUESTS_INTERVAL, onScreen = () => isOnScreen() } = options
  const data = shallowRef<DevtoolsRequestsResponse | null>(null)
  const problem = ref<RequestsProblem | null>(null)
  const updatedAt = ref<number | null>(null)
  const paused = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let latest = 0

  async function load(): Promise<void> {
    // A manual refresh can finish before an earlier poll.
    const id = ++latest
    try {
      const response = await (options.fetch ?? fetch)(options.url ?? getRequestsURL(), { headers: { accept: 'application/json' }, cache: 'no-store' })
      const body = response.ok ? await response.json() as DevtoolsRequestsResponse : null
      if (stopped || id !== latest)
        return
      if (!body || !Array.isArray(body.requests)) {
        problem.value = 'unreachable'
      }
      else if (body.version !== DEVTOOLS_VERSION) {
        problem.value = 'version'
      }
      else {
        data.value = body
        problem.value = null
        updatedAt.value = Date.now()
      }
    }
    catch {
      // The dev server is restarting, or gone.
      if (!stopped && id === latest)
        problem.value = 'unreachable'
    }
  }

  function schedule(): void {
    if (stopped)
      return
    timer = setTimeout(async () => {
      if (!paused.value && onScreen())
        await load()
      schedule()
    }, interval)
  }

  load().then(schedule)

  onScopeDispose(() => {
    stopped = true
    clearTimeout(timer)
  })
  return { data, problem, updatedAt, paused, refresh: load }
}
