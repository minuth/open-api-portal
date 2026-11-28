import { Hono } from 'hono'
import { jsx } from 'hono/jsx'
import { requestHistoryService } from '../services/request-history-service'
import { RequestHistoryRecord } from '../db/schema'
import { MethodBadge } from '../components/method-badge'

export const historyApp = new Hono()

function formatTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  })
}

function getStatusBadgeClass(statusCode: number): string {
  if (statusCode >= 200 && statusCode < 300) return 'status-badge status-2xx'
  if (statusCode >= 300 && statusCode < 400) return 'status-badge status-3xx'
  if (statusCode >= 400 && statusCode < 500) return 'status-badge status-4xx'
  return 'status-badge status-5xx'
}

function HistoryList({
  records,
  endpointId
}: {
  records: RequestHistoryRecord[]
  endpointId?: string
}) {
  if (records.length === 0) {
    return (
      <div class="history-empty">
        No execution history recorded yet for this endpoint. Send a request to log it here.
      </div>
    )
  }

  const clearUrl = endpointId
    ? `/api/history?endpointId=${encodeURIComponent(endpointId)}`
    : '/api/history'

  return (
    <div class="history-list-wrapper">
      <div class="history-toolbar">
        <span class="history-count">{records.length} recent {records.length === 1 ? 'run' : 'runs'}</span>
        <button
          type="button"
          class="btn btn-secondary btn-xs"
          hx-delete={clearUrl}
          hx-target="#playground-history-body"
          hx-swap="innerHTML"
        >
          <span>Clear</span>
        </button>
      </div>
      <div class="history-items">
        {records.map((rec) => {
          const reloadPayload = JSON.stringify({
            endpointId: rec.endpointId,
            baseUrl: rec.baseUrl,
            pathParams: JSON.parse(rec.pathParamsJson || '{}'),
            queryParams: JSON.parse(rec.queryParamsJson || '{}'),
            headers: JSON.parse(rec.requestHeadersJson || '{}'),
            body: rec.requestBody || ''
          })
          return (
            <div key={rec.id} class="history-item">
              <div class="history-item-main">
                <MethodBadge method={rec.method} />
                <span class={getStatusBadgeClass(rec.statusCode)}>
                  {rec.statusCode}
                </span>
                <span class="history-item-url font-mono" title={rec.targetUrl}>
                  {rec.targetUrl}
                </span>
              </div>
              <div class="history-item-meta">
                <span class="badge">{rec.latencyMs} ms</span>
                <span class="history-item-time">{formatTimestamp(rec.createdAt)}</span>
                <button
                  type="button"
                  class="btn btn-secondary btn-xs"
                  x-on:click={`window.dispatchEvent(new CustomEvent('reload-history-request', { detail: ${reloadPayload} }))`}
                >
                  <span>Reload</span>
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

historyApp.get('/api/history', (c) => {
  const user = c.get('user')
  if (!user || user.id.startsWith('ext_')) {
    return c.html(
      <div class="history-empty">Execution history is available for signed-in portal users.</div>
    )
  }

  const specId = (c.req.query('specId') || '').trim() || undefined
  const endpointId = (c.req.query('endpointId') || '').trim() || undefined
  const records = requestHistoryService.listByUser(user.id, { specId, endpointId, limit: 20 })

  return c.html(<HistoryList records={records} endpointId={endpointId} />)
})

historyApp.delete('/api/history', (c) => {
  const user = c.get('user')
  if (!user || user.id.startsWith('ext_')) {
    return c.html(<div class="history-empty">Unauthorized.</div>, 403)
  }

  const endpointId = (c.req.query('endpointId') || '').trim() || undefined
  requestHistoryService.clearForUser(user.id, endpointId)

  return c.html(<HistoryList records={[]} endpointId={endpointId} />)
})
