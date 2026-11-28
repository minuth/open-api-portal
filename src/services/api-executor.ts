import {
  IProxyDispatcher,
  ProxyRequestParams,
  ProxyResponseResult
} from '../types/openapi'
import { ProxyTimeoutError, SsrfBlockedError } from '../types/errors'
import { validateProxyTargetUrl } from '../utils/ssrf-guard'

const MAX_REDIRECTS = 5
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

export class ApiExecutorService implements IProxyDispatcher {
  private readonly defaultTimeoutMs: number

  constructor(defaultTimeoutMs = 15000) {
    this.defaultTimeoutMs = defaultTimeoutMs
  }

  private async fetchWithSafeRedirects(
    initialUrl: URL,
    method: string,
    headers: Record<string, string>,
    body: string | undefined,
    signal: AbortSignal
  ): Promise<Response> {
    let currentUrl = initialUrl
    let currentMethod = method.toUpperCase()
    let currentBody = ['GET', 'HEAD'].includes(currentMethod) ? undefined : body

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await validateProxyTargetUrl(currentUrl.toString())

      const response = await fetch(currentUrl.toString(), {
        method: currentMethod,
        headers,
        body: currentBody,
        redirect: 'manual',
        signal
      })

      if (!REDIRECT_STATUSES.has(response.status)) {
        return response
      }

      const location = response.headers.get('location')
      if (!location) {
        return response
      }

      currentUrl = new URL(location, currentUrl)
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && currentMethod === 'POST')) {
        currentMethod = 'GET'
        currentBody = undefined
      }
    }

    throw new SsrfBlockedError(`Exceeded maximum redirect limit (${MAX_REDIRECTS}).`)
  }

  public async execute(params: ProxyRequestParams): Promise<ProxyResponseResult> {
    const { targetUrl, method, headers = {}, queryParams = {}, body } = params

    const urlObj = await validateProxyTargetUrl(targetUrl)
    for (const [key, val] of Object.entries(queryParams)) {
      if (val !== undefined && val !== null && val !== '') {
        urlObj.searchParams.append(key, val)
      }
    }

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), this.defaultTimeoutMs)

    const reqHeaders: Record<string, string> = { ...headers }
    if (body && !reqHeaders['content-type'] && !reqHeaders['Content-Type']) {
      reqHeaders['Content-Type'] = 'application/json'
    }

    const startTime = performance.now()

    try {
      const response = await this.fetchWithSafeRedirects(urlObj, method, reqHeaders, body, controller.signal)

      const endTime = performance.now()
      clearTimeout(timeoutId)

      const latencyMs = Math.round(endTime - startTime)
      const responseText = await response.text()
      const contentType = response.headers.get('content-type') || 'text/plain'

      const respHeaders: Record<string, string> = {}
      response.headers.forEach((val, key) => {
        respHeaders[key] = val
      })

      return {
        statusCode: response.status,
        statusText: response.statusText,
        headers: respHeaders,
        body: responseText,
        latencyMs,
        contentType
      }
    } catch (err: unknown) {
      clearTimeout(timeoutId)
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ProxyTimeoutError(urlObj.toString(), this.defaultTimeoutMs)
      }
      throw err
    }
  }
}
