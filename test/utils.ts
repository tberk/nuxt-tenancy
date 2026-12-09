import { request } from 'node:http'
import { url } from '@nuxt/test-utils/e2e'

export interface HostResponse {
  status: number
  headers: Record<string, string | string[] | undefined>
  body: string
}

/**
 * Request a path from the test server with a given `Host` header.
 *
 * `fetch` (undici) does not let callers override `Host`, and `*.localhost`
 * names do not resolve on every CI runner, so this goes through `node:http`
 * against the server's loopback address instead.
 */
export function fetchWithHost(path: string, host: string, headers: Record<string, string> = {}, method = 'GET'): Promise<HostResponse> {
  const target = new URL(url(path))
  return new Promise((resolve, reject) => {
    const req = request(target, { method, headers: { ...headers, host } }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => {
        body += chunk
      })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }))
    })
    req.on('error', reject)
    req.end()
  })
}
