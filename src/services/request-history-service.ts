import crypto from 'node:crypto'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { db } from '../db/client'
import { requestHistory, RequestHistoryRecord } from '../db/schema'

const MAX_BODY_CHARS = 16384
const MAX_HISTORY_PER_USER = 50
const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'x-api-key',
  'cookie',
  'set-cookie',
  'proxy-authorization'
])

export interface RecordExecutionInput {
  userId: string
  specId?: string
  endpointId?: string
  method: string
  pathTemplate: string
  baseUrl: string
  targetUrl: string
  statusCode: number
  statusText: string
  latencyMs: number
  pathParams?: Record<string, string>
  queryParams?: Record<string, string>
  requestHeaders?: Record<string, string>
  requestBody?: string
  responseHeaders?: Record<string, string>
  responseBody?: string
}

function truncateText(text: string | undefined): string {
  if (!text) return ''
  if (text.length <= MAX_BODY_CHARS) return text
  return `${text.slice(0, MAX_BODY_CHARS)}\n... [truncated]`
}

export function sanitizeHeaders(headers: Record<string, string> | undefined): Record<string, string> {
  if (!headers) return {}
  const sanitized: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    sanitized[key] = SENSITIVE_HEADER_KEYS.has(key.toLowerCase()) ? '[REDACTED]' : value
  }
  return sanitized
}

export class RequestHistoryService {
  public recordExecution(input: RecordExecutionInput): RequestHistoryRecord {
    const id = `hist_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`
    const now = new Date().toISOString()

    const row = {
      id,
      userId: input.userId,
      specId: input.specId || '',
      endpointId: input.endpointId || '',
      method: input.method.toUpperCase(),
      pathTemplate: input.pathTemplate,
      baseUrl: input.baseUrl,
      targetUrl: input.targetUrl,
      statusCode: input.statusCode,
      statusText: input.statusText,
      latencyMs: input.latencyMs,
      pathParamsJson: JSON.stringify(input.pathParams || {}),
      queryParamsJson: JSON.stringify(input.queryParams || {}),
      requestHeadersJson: JSON.stringify(sanitizeHeaders(input.requestHeaders)),
      requestBody: truncateText(input.requestBody),
      responseHeadersJson: JSON.stringify(sanitizeHeaders(input.responseHeaders)),
      responseBody: truncateText(input.responseBody),
      createdAt: now
    }

    db.insert(requestHistory).values(row).run()
    this.pruneOldForUser(input.userId)
    return row
  }

  public listByUser(
    userId: string,
    options?: { specId?: string; endpointId?: string; limit?: number }
  ): RequestHistoryRecord[] {
    const conditions = [eq(requestHistory.userId, userId)]
    if (options?.specId) {
      conditions.push(eq(requestHistory.specId, options.specId))
    }
    if (options?.endpointId) {
      conditions.push(eq(requestHistory.endpointId, options.endpointId))
    }

    const limit = Math.min(Math.max(options?.limit ?? 20, 1), MAX_HISTORY_PER_USER)
    return db
      .select()
      .from(requestHistory)
      .where(and(...conditions))
      .orderBy(desc(requestHistory.createdAt))
      .limit(limit)
      .all()
  }

  public clearForUser(userId: string, endpointId?: string): number {
    const condition = endpointId
      ? and(eq(requestHistory.userId, userId), eq(requestHistory.endpointId, endpointId))
      : eq(requestHistory.userId, userId)
    const result = db.delete(requestHistory).where(condition).run()
    return result.changes
  }

  private pruneOldForUser(userId: string): void {
    const rows = db
      .select({ id: requestHistory.id })
      .from(requestHistory)
      .where(eq(requestHistory.userId, userId))
      .orderBy(desc(requestHistory.createdAt))
      .all()

    if (rows.length <= MAX_HISTORY_PER_USER) return
    const idsToDelete = rows.slice(MAX_HISTORY_PER_USER).map((r) => r.id)
    db.delete(requestHistory).where(inArray(requestHistory.id, idsToDelete)).run()
  }
}

export const requestHistoryService = new RequestHistoryService()
