import { ActualRequestData } from '../types/openapi'

function filterOutgoingHeaders(headers: Record<string, string>): Array<[string, string]> {
  return Object.entries(headers || {}).filter(([name]) => {
    const lower = name.toLowerCase()
    return lower !== 'host' && lower !== 'content-length'
  })
}

export function buildCurlSnippet(request: ActualRequestData): string {
  const method = request.method.toUpperCase()
  let curl = `curl -X ${method} '${request.url}'`
  for (const [name, value] of filterOutgoingHeaders(request.headers)) {
    const escaped = value.replace(/'/g, `'\\''`)
    curl += ` \\\n  -H '${name}: ${escaped}'`
  }
  if (request.body && !['GET', 'HEAD'].includes(method)) {
    const escapedBody = request.body.replace(/'/g, `'\\''`)
    curl += ` \\\n  --data-raw '${escapedBody}'`
  }
  return curl
}

export function buildFetchSnippet(request: ActualRequestData): string {
  const method = request.method.toUpperCase()
  const headersObj = Object.fromEntries(filterOutgoingHeaders(request.headers))
  const options: Record<string, unknown> = {
    method,
    ...(Object.keys(headersObj).length > 0 ? { headers: headersObj } : {})
  }

  if (request.body && !['GET', 'HEAD'].includes(method)) {
    options.body = request.body
  }

  return `const response = await fetch(${JSON.stringify(request.url)}, ${JSON.stringify(options, null, 2)});\nconst data = await response.text();\nconsole.log(response.status, data);`
}

export function buildAxiosSnippet(request: ActualRequestData): string {
  const method = request.method.toLowerCase()
  const headersObj = Object.fromEntries(filterOutgoingHeaders(request.headers))
  const config: Record<string, unknown> = {
    method,
    url: request.url,
    ...(Object.keys(headersObj).length > 0 ? { headers: headersObj } : {})
  }

  if (request.body && !['get', 'head'].includes(method)) {
    try {
      config.data = JSON.parse(request.body)
    } catch {
      config.data = request.body
    }
  }

  return `import axios from 'axios';\n\nconst { status, data } = await axios.request(${JSON.stringify(config, null, 2)});\nconsole.log(status, data);`
}
