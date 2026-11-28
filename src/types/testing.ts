export type ProfileAuthType = 'none' | 'bearer' | 'apiKey' | 'basic'

export interface ProfileAuthConfig {
  type: ProfileAuthType
  token?: string
  apiKeyName?: string
  apiKeyIn?: 'header' | 'query'
  apiKeyValue?: string
  username?: string
  password?: string
  customHeaders?: Record<string, string>
}

export interface AllowedEndpointRef {
  method: string
  path: string
}

export interface TestProfileView {
  id: string
  userId: string
  name: string
  specId: string
  baseUrl: string
  authType: ProfileAuthType
  allowedEndpoints: AllowedEndpointRef[]
  mcpEnabled: boolean
  createdAt: string
  updatedAt: string
}

export interface TestProfileWithAuth extends TestProfileView {
  authConfig: ProfileAuthConfig
}

export interface TestProfileInput {
  name: string
  specId: string
  baseUrl: string
  authConfig: ProfileAuthConfig
  allowedEndpoints: AllowedEndpointRef[]
  mcpEnabled: boolean
}

export type AssertionOperator = 'eq' | 'ne' | 'contains' | 'gt' | 'lt' | 'exists' | 'length'

export interface StepAssertion {
  source?: 'body' | 'header' | 'latency'
  path?: string
  op: AssertionOperator
  value?: unknown
}

export interface TestScenarioStep {
  name?: string
  method: string
  path: string
  pathParams?: Record<string, string>
  queryParams?: Record<string, string>
  headers?: Record<string, string>
  body?: unknown
  skipAuth?: boolean
  expectedStatus: number | number[]
  validateSchema?: boolean
  capture?: Record<string, string>
  assertions?: StepAssertion[]
}

export interface TestScenarioInput {
  name: string
  description?: string
  steps: TestScenarioStep[]
}

export interface SchemaViolation {
  path: string
  expected: string
  actual: string
}

export interface StepExecutionResult {
  stepName: string
  method: string
  path: string
  resolvedPath: string
  passed: boolean
  expectedStatus: number[]
  actualStatus: number
  latencyMs: number
  requestHeaders: Record<string, string>
  requestBody?: string
  responseHeaders: Record<string, string>
  responseBody?: string
  schemaViolations: SchemaViolation[]
  assertionFailures?: SchemaViolation[]
  error?: string
}

export interface ScenarioExecutionResult {
  name: string
  description?: string
  passed: boolean
  durationMs: number
  steps: StepExecutionResult[]
}

export interface McpFailureDiagnostic {
  scenario: string
  step: string
  expected: { status: number[] }
  actual: { status: number }
  schemaDiff: SchemaViolation[]
  assertionDiff?: SchemaViolation[]
  errorExcerpt?: string
}

export interface McpRunDiagnosticResult {
  runId: string
  reportUrl: string
  summary: {
    total: number
    passed: number
    failed: number
    durationMs: number
  }
  failures: McpFailureDiagnostic[]
}
