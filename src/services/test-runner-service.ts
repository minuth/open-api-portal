import * as crypto from 'node:crypto'
import { db } from '../db/client'
import { testRuns, TestRunRecord } from '../db/schema'
import { EndpointOperation, OpenApiDocument, SchemaObject } from '../types/openapi'
import {
  AllowedEndpointRef,
  McpFailureDiagnostic,
  McpRunDiagnosticResult,
  ProfileAuthConfig,
  ScenarioExecutionResult,
  SchemaViolation,
  StepAssertion,
  StepExecutionResult,
  TestProfileWithAuth,
  TestScenarioInput,
  TestScenarioStep
} from '../types/testing'
import { ApiExecutorService } from './api-executor'
import { schemaValidatorService } from './schema-validator-service'
import { localStorageProvider, memoryStorageProvider } from './storage-instances'
import { testProfileService } from './test-profile-service'

const MAX_SCENARIOS = 25
const MAX_STEPS_PER_SCENARIO = 10
const STEP_TIMEOUT_MS = 10000
const MAX_DB_BODY_CHARS = 65536
const MAX_MCP_EXCERPT_CHARS = 500
const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'x-api-key',
  'cookie',
  'set-cookie',
  'proxy-authorization'
])

export interface ExecuteRunResult {
  runRecord: TestRunRecord
  results: ScenarioExecutionResult[]
  diagnostic: McpRunDiagnosticResult
}

/**
 * Executes multi-step API test scenarios against a Test Profile's hidden target URL and auth config.
 */
export class TestRunnerService {
  private readonly executor: ApiExecutorService

  constructor() {
    this.executor = new ApiExecutorService(STEP_TIMEOUT_MS)
  }

  public async loadSpecForProfile(specId: string, userId: string): Promise<OpenApiDocument | null> {
    const local = await localStorageProvider.getSpec(specId, userId)
    if (local) return local
    return memoryStorageProvider.getSpec(specId, userId)
  }

  public async runScenarios(
    profileId: string,
    userId: string,
    scenarios: TestScenarioInput[],
    triggeredBy: 'mcp' | 'ui',
    portalBaseUrl = '',
    allowedEndpointsOverride?: AllowedEndpointRef[],
    suiteId?: string
  ): Promise<ExecuteRunResult> {
    const profile = testProfileService.getProfileWithAuth(profileId, userId)
    if (!profile) {
      throw new Error(`Test profile "${profileId}" not found.`)
    }

    const spec = await this.loadSpecForProfile(profile.specId, userId)
    if (!spec) {
      throw new Error(`OpenAPI spec "${profile.specId}" not found.`)
    }

    const boundedScenarios = scenarios.slice(0, MAX_SCENARIOS)
    const runStart = performance.now()
    const results: ScenarioExecutionResult[] = []

    for (const scenario of boundedScenarios) {
      const scenarioResult = await this.executeScenario(scenario, profile, spec, allowedEndpointsOverride)
      results.push(scenarioResult)
    }

    const durationMs = Math.round(performance.now() - runStart)
    const passedCount = results.filter((r) => r.passed).length
    const failedCount = results.length - passedCount
    const runId = `run_${crypto.randomBytes(6).toString('hex')}`

    const runRecord: TestRunRecord = {
      id: runId,
      profileId: profile.id,
      suiteId: suiteId || null,
      userId,
      triggeredBy,
      scenariosJson: JSON.stringify(boundedScenarios),
      resultsJson: JSON.stringify(results),
      passedCount,
      failedCount,
      durationMs,
      createdAt: new Date().toISOString()
    }

    db.insert(testRuns).values(runRecord).run()

    const reportPath = `/reports/${runId}`
    const reportUrl = portalBaseUrl ? `${portalBaseUrl.replace(/\/+$/, '')}${reportPath}` : reportPath

    const diagnostic = this.buildMcpDiagnostic(runId, reportUrl, results, durationMs)
    return { runRecord, results, diagnostic }
  }

  private async executeScenario(
    scenario: TestScenarioInput,
    profile: TestProfileWithAuth,
    spec: OpenApiDocument,
    allowedEndpointsOverride?: AllowedEndpointRef[]
  ): Promise<ScenarioExecutionResult> {
    const start = performance.now()
    const vars: Record<string, string> = {}
    const stepResults: StepExecutionResult[] = []
    let allPassed = true

    const steps = (scenario.steps || []).slice(0, MAX_STEPS_PER_SCENARIO)
    for (let idx = 0; idx < steps.length; idx++) {
      const step = steps[idx]
      const res = await this.executeStep(step, idx, vars, profile, spec, allowedEndpointsOverride)
      stepResults.push(res)
      if (!res.passed) {
        allPassed = false
      }
    }

    return {
      name: scenario.name,
      description: scenario.description,
      passed: allPassed,
      durationMs: Math.round(performance.now() - start),
      steps: stepResults
    }
  }

  private async executeStep(
    step: TestScenarioStep,
    index: number,
    vars: Record<string, string>,
    profile: TestProfileWithAuth,
    spec: OpenApiDocument,
    allowedEndpointsOverride?: AllowedEndpointRef[]
  ): Promise<StepExecutionResult> {
    const stepName = step.name?.trim() || `${step.method.toUpperCase()} ${step.path} (#${index + 1})`
    const expectedStatuses = Array.isArray(step.expectedStatus)
      ? step.expectedStatus
      : [step.expectedStatus]

    if (!this.isEndpointAllowed(step.method, step.path, profile, allowedEndpointsOverride)) {
      return {
        stepName,
        method: step.method.toUpperCase(),
        path: step.path,
        resolvedPath: step.path,
        passed: false,
        expectedStatus: expectedStatuses,
        actualStatus: 0,
        latencyMs: 0,
        requestHeaders: {},
        responseHeaders: {},
        schemaViolations: [],
        error: `Endpoint "${step.method.toUpperCase()} ${step.path}" is not in this profile's allowed endpoints.`
      }
    }

    const resolvedPath = this.resolvePath(step.path, step.pathParams, vars)
    const targetUrl = `${profile.baseUrl}${resolvedPath.startsWith('/') ? '' : '/'}${resolvedPath}`
    const queryParams = this.interpolateRecord(step.queryParams, vars)
    const headers = this.interpolateRecord(step.headers, vars)

    if (!step.skipAuth) {
      this.applyAuth(profile.authConfig, headers, queryParams)
    }

    const bodyStr = this.serializeBody(step.body, vars)

    try {
      const resp = await this.executor.execute({
        targetUrl,
        method: step.method.toUpperCase(),
        headers,
        queryParams,
        body: bodyStr
      })

      if (step.capture) {
        this.extractCaptures(resp.body, resp.headers, step.capture, vars)
      }

      const statusMatches = expectedStatuses.includes(resp.statusCode)
      const shouldValidateSchema = step.validateSchema !== false
      let schemaViolations: SchemaViolation[] = []

      if (shouldValidateSchema && statusMatches) {
        const endpoint = this.findSpecEndpoint(spec, step.method, step.path)
        const responseSchema = this.findResponseSchema(endpoint, resp.statusCode)
        if (responseSchema) {
          schemaViolations = schemaValidatorService.validateResponseBody(
            resp.body,
            responseSchema,
            spec.components
          )
        }
      }

      const assertionFailures =
        statusMatches && step.assertions?.length
          ? this.evaluateAssertions(step.assertions, resp.body, resp.headers, resp.latencyMs, vars)
          : []

      const passed = statusMatches && schemaViolations.length === 0 && assertionFailures.length === 0
      return {
        stepName,
        method: step.method.toUpperCase(),
        path: step.path,
        resolvedPath,
        passed,
        expectedStatus: expectedStatuses,
        actualStatus: resp.statusCode,
        latencyMs: resp.latencyMs,
        requestHeaders: this.redactHeaders(headers, profile.authConfig),
        requestBody: bodyStr ? this.truncateForDb(bodyStr) : undefined,
        responseHeaders: this.redactHeaders(resp.headers, profile.authConfig),
        responseBody: this.truncateForDb(resp.body),
        schemaViolations,
        ...(assertionFailures.length > 0 ? { assertionFailures } : {})
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      return {
        stepName,
        method: step.method.toUpperCase(),
        path: step.path,
        resolvedPath,
        passed: false,
        expectedStatus: expectedStatuses,
        actualStatus: 0,
        latencyMs: 0,
        requestHeaders: this.redactHeaders(headers, profile.authConfig),
        requestBody: bodyStr ? this.truncateForDb(bodyStr) : undefined,
        responseHeaders: {},
        schemaViolations: [],
        error: message
      }
    }
  }

  private isEndpointAllowed(
    method: string,
    path: string,
    profile: TestProfileWithAuth,
    allowedEndpointsOverride?: AllowedEndpointRef[]
  ): boolean {
    const list = allowedEndpointsOverride !== undefined ? allowedEndpointsOverride : profile.allowedEndpoints
    if (list.length === 0) return true
    const upper = method.toUpperCase()
    return list.some(
      (ep) => ep.method.toUpperCase() === upper && ep.path === path
    )
  }

  private resolvePath(
    rawPath: string,
    pathParams: Record<string, string> | undefined,
    vars: Record<string, string>
  ): string {
    let resolved = this.interpolateString(rawPath, vars)
    if (pathParams) {
      for (const [key, val] of Object.entries(pathParams)) {
        const interpolated = encodeURIComponent(this.interpolateString(val, vars))
        resolved = resolved.replace(`{${key}}`, interpolated)
      }
    }
    return resolved
  }

  private interpolateString(input: string, vars: Record<string, string>): string {
    return input.replace(/\{\{([$a-zA-Z0-9_.-]+)\}\}/g, (_, key: string) => {
      if (key === '$uuid') return crypto.randomUUID()
      if (key === '$timestamp') return String(Date.now())
      if (key === '$isoNow') return new Date().toISOString()
      if (key === '$randomInt') return String(Math.floor(Math.random() * 1000000))
      return vars[key] !== undefined ? vars[key] : `{{${key}}}`
    })
  }

  private interpolateRecord(
    record: Record<string, string> | undefined,
    vars: Record<string, string>
  ): Record<string, string> {
    if (!record) return {}
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(record)) {
      out[k] = this.interpolateString(String(v), vars)
    }
    return out
  }

  private serializeBody(body: unknown, vars: Record<string, string>): string | undefined {
    if (body === undefined || body === null) return undefined
    const raw = typeof body === 'string' ? body : JSON.stringify(body)
    return this.interpolateString(raw, vars)
  }

  private applyAuth(
    auth: ProfileAuthConfig,
    headers: Record<string, string>,
    queryParams: Record<string, string>
  ): void {
    if (auth.customHeaders) {
      for (const [k, v] of Object.entries(auth.customHeaders)) {
        if (k.trim()) headers[k.trim()] = v
      }
    }

    if (auth.type === 'bearer' && auth.token) {
      headers['Authorization'] = `Bearer ${auth.token}`
    } else if (auth.type === 'basic' && (auth.username || auth.password)) {
      const encoded = Buffer.from(`${auth.username}:${auth.password || ''}`).toString('base64')
      headers['Authorization'] = `Basic ${encoded}`
    } else if (auth.type === 'apiKey' && auth.apiKeyName && auth.apiKeyValue) {
      if (auth.apiKeyIn === 'query') {
        queryParams[auth.apiKeyName] = auth.apiKeyValue
      } else {
        headers[auth.apiKeyName] = auth.apiKeyValue
      }
    }
  }

  private extractCaptures(
    bodyText: string,
    responseHeaders: Record<string, string>,
    captures: Record<string, string>,
    vars: Record<string, string>
  ): void {
    let parsed: unknown
    let parsedOk = false
    try {
      parsed = JSON.parse(bodyText)
      parsedOk = true
    } catch {
      parsedOk = false
    }

    const lowerHeaders: Record<string, string> = {}
    for (const [hk, hv] of Object.entries(responseHeaders)) {
      lowerHeaders[hk.toLowerCase()] = hv
    }

    for (const [varName, expr] of Object.entries(captures)) {
      const trimmed = expr.trim()
      if (trimmed.toLowerCase().startsWith('header.')) {
        const headerKey = trimmed.slice('header.'.length).trim().toLowerCase()
        const hVal = lowerHeaders[headerKey]
        if (hVal !== undefined) {
          vars[varName] = hVal
        }
        continue
      }

      if (!parsedOk) continue
      const cleanPath = trimmed.replace(/^\$\.?/, '')
      const val = this.getByDotPath(parsed, cleanPath)
      if (val !== undefined && val !== null) {
        vars[varName] = typeof val === 'string' ? val : JSON.stringify(val)
      }
    }
  }

  private evaluateAssertions(
    assertions: StepAssertion[],
    bodyText: string,
    responseHeaders: Record<string, string>,
    latencyMs: number,
    vars: Record<string, string>
  ): SchemaViolation[] {
    let parsedBody: unknown
    let bodyParsedOk = false
    try {
      parsedBody = JSON.parse(bodyText)
      bodyParsedOk = true
    } catch {
      bodyParsedOk = false
    }

    const lowerHeaders: Record<string, string> = {}
    for (const [hk, hv] of Object.entries(responseHeaders)) {
      lowerHeaders[hk.toLowerCase()] = hv
    }

    const failures: SchemaViolation[] = []
    for (const rule of assertions) {
      const source = rule.source || 'body'
      const label = source === 'latency' ? '$.latencyMs' : `${source}:${rule.path || '$'}`
      let actualVal: unknown

      if (source === 'latency') {
        actualVal = latencyMs
      } else if (source === 'header') {
        const key = (rule.path || '').trim().toLowerCase()
        actualVal = lowerHeaders[key]
      } else {
        if (!bodyParsedOk) {
          failures.push({
            path: label,
            expected: `${rule.op} ${JSON.stringify(rule.value ?? '')}`,
            actual: 'Non-JSON response body'
          })
          continue
        }
        const cleanPath = (rule.path || '').replace(/^\$\.?/, '')
        actualVal = this.getByDotPath(parsedBody, cleanPath)
      }

      const expectedVal =
        typeof rule.value === 'string' ? this.interpolateString(rule.value, vars) : rule.value

      const ok = this.checkAssertionOperator(rule.op, actualVal, expectedVal)
      if (!ok) {
        failures.push({
          path: label,
          expected: `${rule.op}${expectedVal !== undefined ? ` ${JSON.stringify(expectedVal)}` : ''}`,
          actual: actualVal === undefined ? 'undefined' : JSON.stringify(actualVal)
        })
      }
    }
    return failures
  }

  private checkAssertionOperator(op: StepAssertion['op'], actual: unknown, expected: unknown): boolean {
    if (op === 'exists') return actual !== undefined && actual !== null
    if (op === 'eq') return JSON.stringify(actual) === JSON.stringify(expected)
    if (op === 'ne') return JSON.stringify(actual) !== JSON.stringify(expected)
    if (op === 'contains') {
      if (typeof actual === 'string') return actual.includes(String(expected ?? ''))
      if (Array.isArray(actual)) return actual.some((item) => JSON.stringify(item) === JSON.stringify(expected))
      return false
    }
    if (op === 'gt') return typeof actual === 'number' && typeof expected === 'number' && actual > expected
    if (op === 'lt') return typeof actual === 'number' && typeof expected === 'number' && actual < expected
    if (op === 'length') {
      const len = Array.isArray(actual) || typeof actual === 'string' ? actual.length : -1
      return typeof expected === 'number' && len === expected
    }
    return false
  }

  private getByDotPath(obj: unknown, dotPath: string): unknown {
    if (!dotPath) return obj
    const segments = dotPath
      .replace(/\[(\d+)\]/g, '.$1')
      .split('.')
      .filter((s) => s.length > 0)
    let cur: unknown = obj
    for (const seg of segments) {
      if (cur === null || cur === undefined || typeof cur !== 'object') {
        return undefined
      }
      if (Array.isArray(cur)) {
        const idx = Number(seg)
        if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) {
          return undefined
        }
        cur = cur[idx]
      } else {
        cur = (cur as Record<string, unknown>)[seg]
      }
    }
    return cur
  }

  private findSpecEndpoint(spec: OpenApiDocument, method: string, path: string): EndpointOperation | undefined {
    const lower = method.toLowerCase()
    return spec.endpoints.find((ep) => ep.method.toLowerCase() === lower && ep.path === path)
  }

  private findResponseSchema(endpoint: EndpointOperation | undefined, statusCode: number): SchemaObject | undefined {
    if (!endpoint) return undefined
    const statusStr = String(statusCode)
    const match =
      endpoint.responses.find((r) => r.statusCode === statusStr) ||
      endpoint.responses.find((r) => r.statusCode === `${statusStr[0]}XX`) ||
      endpoint.responses.find((r) => r.statusCode === 'default')

    if (!match?.content) return undefined
    const jsonMedia = match.content['application/json'] || Object.values(match.content)[0]
    return jsonMedia?.schema
  }

  private redactHeaders(
    headers: Record<string, string>,
    auth: ProfileAuthConfig
  ): Record<string, string> {
    const extraSecretKey = auth.apiKeyName?.toLowerCase()
    const customKeys = new Set(
      Object.keys(auth.customHeaders || {}).map((k) => k.toLowerCase())
    )
    const out: Record<string, string> = {}

    for (const [k, v] of Object.entries(headers)) {
      const lower = k.toLowerCase()
      if (
        SENSITIVE_HEADER_KEYS.has(lower) ||
        (extraSecretKey && lower === extraSecretKey) ||
        customKeys.has(lower)
      ) {
        out[k] = '[REDACTED]'
      } else {
        out[k] = v
      }
    }
    return out
  }

  private truncateForDb(text: string): string {
    if (text.length <= MAX_DB_BODY_CHARS) return text
    return `${text.slice(0, MAX_DB_BODY_CHARS)}\n...[truncated]`
  }

  private buildMcpDiagnostic(
    runId: string,
    reportUrl: string,
    results: ScenarioExecutionResult[],
    durationMs: number
  ): McpRunDiagnosticResult {
    const failures: McpFailureDiagnostic[] = []
    for (const scenario of results) {
      if (scenario.passed) continue
      for (const step of scenario.steps) {
        if (step.passed) continue
        const rawExcerpt = step.error || step.responseBody || ''
        const errorExcerpt = rawExcerpt
          ? rawExcerpt.slice(0, MAX_MCP_EXCERPT_CHARS)
          : undefined

        failures.push({
          scenario: scenario.name,
          step: `${step.method} ${step.resolvedPath}`,
          expected: { status: step.expectedStatus },
          actual: { status: step.actualStatus },
          schemaDiff: step.schemaViolations,
          ...(step.assertionFailures?.length ? { assertionDiff: step.assertionFailures } : {}),
          ...(errorExcerpt && !step.schemaViolations.length && !step.assertionFailures?.length
            ? { errorExcerpt }
            : {})
        })
      }
    }

    const passed = results.filter((r) => r.passed).length
    return {
      runId,
      reportUrl,
      summary: {
        total: results.length,
        passed,
        failed: results.length - passed,
        durationMs
      },
      failures
    }
  }
}

export const testRunnerService = new TestRunnerService()
