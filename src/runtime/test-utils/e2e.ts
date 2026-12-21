import { Buffer } from 'node:buffer'
import { request } from 'node:http'
import type { IncomingHttpHeaders } from 'node:http'
import { url } from '@nuxt/test-utils/e2e'

/** What `fetchWithHost` answers with. */
export interface HostResponse {
  /** The HTTP status, such as `200` or `404`. */
  status: number
  /** The response headers, with names in lower case. `set-cookie` is an array. */
  headers: IncomingHttpHeaders
  /** The response body as received, without content decoding. */
  bytes: Buffer
  /** The same bytes decoded as UTF-8. */
  body: string
}

/** Options for `fetchWithHost`. */
export interface FetchWithHostOptions {
  /** @default 'GET' */
  method?: string
  /** Request headers. A `host` header here is replaced by the `host` argument. */
  headers?: Record<string, string>
  /** The request body, sent as given. */
  body?: string
}

/**
 * Requests a path of the test server under a tenant's host, which `$fetch`
 * and `fetch` cannot do: they set the `Host` header from the URL and drop one
 * passed in `headers`.
 *
 * The request goes to the address of the server that `setup()` started, so the
 * host needs no DNS entry. Redirects are not followed, and the answer is never
 * thrown on its status: a 404 resolves like a 200.
 *
 * @param path The path, with its query string, such as `/api/projects?page=2`.
 * @param host The `Host` header, such as `acme.example.com`.
 *
 * @example
 * ```ts
 * const res = await fetchWithHost('/api/projects', 'acme.example.com')
 * expect(res.status).toBe(200)
 * ```
 */
export function fetchWithHost(path: string, host: string, options: FetchWithHostOptions = {}): Promise<HostResponse> {
  const headers: Record<string, string> = {}
  for (const [name, value] of Object.entries(options.headers ?? {})) {
    if (name.toLowerCase() !== 'host')
      headers[name] = value
  }
  headers.host = host
  return new Promise((resolve, reject) => {
    // Node would otherwise fill an empty Host with the listener address.
    const req = request(new URL(url(path)), { method: options.method ?? 'GET', headers, setHost: false }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('end', () => {
        const bytes = Buffer.concat(chunks)
        resolve({ status: res.statusCode ?? 0, headers: res.headers, bytes, body: bytes.toString('utf8') })
      })
      res.on('error', reject)
    })
    req.on('error', reject)
    req.end(options.body)
  })
}

/**
 * The URL of a path of the test server under another host name, for browser
 * tests: a browser sets the `Host` header from the URL it opens. The port stays
 * the test server's.
 *
 * The browser has to reach that name. Chromium resolves every `*.localhost`
 * name to the loopback address, so use hosts below `localhost`, with
 * `localhost` in `rootDomains`.
 *
 * @param path The path, with its query string, such as `/dashboard`.
 * @param host The host name, without a port, such as `acme.localhost`.
 *
 * @example
 * ```ts
 * const page = await createPage()
 * await page.goto(urlWithHost('/', 'acme.localhost'), { waitUntil: 'hydration' })
 * ```
 */
export function urlWithHost(path: string, host: string): string {
  // A URL would read a port, a path or credentials in `host` as parts of
  // their own, or drop them without an error.
  if (!/^[\w.-]+$/.test(host))
    throw new TypeError(`[nuxt-tenancy] urlWithHost() takes a host name without a port, such as "acme.localhost", not "${host}".`)
  const target = new URL(url(path))
  target.hostname = host
  // The setter silently ignores some names (acme.123) and rewrites others (127.1).
  if (target.hostname !== host.toLowerCase())
    throw new TypeError(`[nuxt-tenancy] urlWithHost() cannot represent "${host}" as a browser host name.`)
  return target.href
}
