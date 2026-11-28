import { Hono } from 'hono'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'
import { mcpTokenService } from '../services/mcp-token-service'
import { testProfileService } from '../services/test-profile-service'
import { testRunnerService } from '../services/test-runner-service'
import { testSuiteService } from '../services/test-suite-service'
import { EndpointOperation } from '../types/openapi'
import { TestScenarioInput } from '../types/testing'

export const mcpApp = new Hono()

const assertionSchema = z.object({
  source: z
    .enum(['body', 'header', 'latency'])
    .optional()
    .describe('Target to assert against (default: body)'),
  path: z
    .string()
    .optional()
    .describe('JSONPath e.g. $.items[0].id for body, or lowercase header name for header'),
  op: z
    .enum(['eq', 'ne', 'contains', 'gt', 'lt', 'exists', 'length'])
    .describe('Comparison operator'),
  value: z
    .union([z.string(), z.number(), z.boolean()])
    .optional()
    .describe('Expected value (or expected length for op="length")')
})

const scenarioStepSchema = z.object({
  name: z.string().optional().describe('Human-readable step label'),
  method: z.string().describe('HTTP method (GET, POST, PUT, PATCH, DELETE)'),
  path: z.string().describe('OpenAPI endpoint path, e.g. /users/{id}'),
  pathParams: z
    .record(z.string(), z.string())
    .optional()
    .describe('Path parameter values; supports {{var}} and {{$uuid}}/{{$timestamp}}/{{$isoNow}}/{{$randomInt}}'),
  queryParams: z
    .record(z.string(), z.string())
    .optional()
    .describe('Query parameters; supports {{var}} and built-in tokens'),
  headers: z
    .record(z.string(), z.string())
    .optional()
    .describe('Custom request headers; supports {{var}} and built-in tokens'),
  body: z
    .unknown()
    .optional()
    .describe('JSON request body; string values support {{var}} and built-in tokens'),
  skipAuth: z
    .boolean()
    .optional()
    .describe('Set true to omit profile auth headers/cookies for negative 401/403 tests'),
  expectedStatus: z
    .union([z.number(), z.array(z.number())])
    .describe('Expected HTTP status code or array of acceptable codes'),
  validateSchema: z
    .boolean()
    .optional()
    .describe('Validate JSON response against OpenAPI schema (default true)'),
  capture: z
    .record(z.string(), z.string())
    .optional()
    .describe('Extract variables for later steps, e.g. { "id": "$.items[0].id", "loc": "header.location" }'),
  assertions: z
    .array(assertionSchema)
    .optional()
    .describe('Value, header, or latency assertions to evaluate on the response')
})

const scenarioSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  steps: z.array(scenarioStepSchema).min(1)
})

function formatEndpointContract(ep: EndpointOperation, componentsSchemas?: Record<string, unknown>) {
  return {
    method: ep.method.toUpperCase(),
    path: ep.path,
    summary: ep.summary,
    description: ep.description,
    parameters: ep.parameters.map((p) => ({
      name: p.name,
      in: p.in,
      required: Boolean(p.required),
      schema: p.schema,
      example: p.example
    })),
    requestBody: ep.requestBody,
    responses: ep.responses.map((r) => ({
      statusCode: r.statusCode,
      description: r.description,
      schema: r.content?.['application/json']?.schema
    })),
    ...(componentsSchemas ? { componentSchemas: componentsSchemas } : {})
  }
}

function createPortalMcpServer(userId: string, portalBaseUrl: string): McpServer {
  const server = new McpServer({
    name: 'open-api-portal',
    version: '1.0.0'
  })

  server.registerTool(
    'list_test_profiles',
    {
      description:
        'List test profiles configured in Open API Portal (environment, OpenAPI spec, and auth status) without exposing target URLs or secrets. Use list_mcp_suites with a profileId to discover MCP test suites.'
    },
    async () => {
      const profiles = testProfileService.listProfiles(userId)
      const mcpSuites = testSuiteService.listMcpSuites(userId)
      const items = await Promise.all(
        profiles.map(async (p) => {
          const spec = await testRunnerService.loadSpecForProfile(p.specId, userId)
          const suitesForProfile = mcpSuites.filter((s) => s.profileId === p.id)
          return {
            id: p.id,
            name: p.name,
            specId: p.specId,
            specTitle: spec?.title || p.specId,
            specVersion: spec?.version || '',
            authConfigured: p.authType !== 'none',
            mcpSuitesCount: suitesForProfile.length
          }
        })
      )

      return {
        content: [{ type: 'text', text: JSON.stringify({ profiles: items }, null, 2) }]
      }
    }
  )

  server.registerTool(
    'list_mcp_suites',
    {
      description:
        'List MCP test suites configured in Open API Portal, optionally filtered by profileId. Returns suite IDs, parent profile info, and allowed endpoint counts without exposing target URLs or secrets.',
      inputSchema: {
        profileId: z.string().optional().describe('Optional test profile ID from list_test_profiles to filter suites')
      }
    },
    async ({ profileId }) => {
      const suites = testSuiteService.listMcpSuites(userId, profileId)
      const profiles = testProfileService.listProfiles(userId)
      const profileMap = new Map(profiles.map((p) => [p.id, p]))

      const items = await Promise.all(
        suites.map(async (s) => {
          const profile = profileMap.get(s.profileId)
          const spec = profile ? await testRunnerService.loadSpecForProfile(profile.specId, userId) : null
          const allowed = testSuiteService.parseAllowedEndpoints(s.allowedEndpointsJson)
          return {
            id: s.id,
            name: s.name,
            profileId: s.profileId,
            profileName: profile?.name || s.profileId,
            specId: profile?.specId || '',
            specTitle: spec?.title || profile?.specId || '',
            specVersion: spec?.version || '',
            authConfigured: profile ? profile.authType !== 'none' : false,
            allowedEndpointsCount: allowed.length || spec?.endpoints.length || 0
          }
        })
      )

      return {
        content: [{ type: 'text', text: JSON.stringify({ suites: items }, null, 2) }]
      }
    }
  )

  server.registerTool(
    'get_suite_endpoints',
    {
      description:
        'Get the OpenAPI endpoint contracts (parameters, requestBody, response schemas) for the endpoints allowed in an MCP test suite.',
      inputSchema: {
        suiteId: z.string().describe('The MCP test suite ID from list_mcp_suites')
      }
    },
    async ({ suiteId }) => {
      const suite = testSuiteService.getSuite(suiteId, userId)
      if (!suite) {
        return {
          isError: true,
          content: [{ type: 'text', text: `Test suite "${suiteId}" not found.` }]
        }
      }
      if (suite.mode !== 'mcp') {
        return {
          isError: true,
          content: [{ type: 'text', text: `Test suite "${suite.name}" is a manual suite, not an MCP suite.` }]
        }
      }

      const profile = testProfileService.getProfileWithAuth(suite.profileId, userId)
      if (!profile) {
        return {
          isError: true,
          content: [{ type: 'text', text: `Parent test profile "${suite.profileId}" not found.` }]
        }
      }

      const spec = await testRunnerService.loadSpecForProfile(profile.specId, userId)
      if (!spec) {
        return {
          isError: true,
          content: [{ type: 'text', text: `OpenAPI spec "${profile.specId}" not found.` }]
        }
      }

      const allowed = testSuiteService.parseAllowedEndpoints(suite.allowedEndpointsJson)
      const filteredEndpoints =
        allowed.length === 0
          ? spec.endpoints
          : spec.endpoints.filter((ep) =>
              allowed.some(
                (a) => a.method.toUpperCase() === ep.method.toUpperCase() && a.path === ep.path
              )
            )

      const payload = {
        suiteId: suite.id,
        suiteName: suite.name,
        profileId: profile.id,
        profileName: profile.name,
        specTitle: spec.title,
        specVersion: spec.version,
        authConfigured: profile.authType !== 'none',
        endpoints: filteredEndpoints.map((ep) => formatEndpointContract(ep)),
        components: spec.components?.schemas || {}
      }

      return {
        content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }]
      }
    }
  )

  server.registerTool(
    'run_test_scenarios',
    {
      description:
        'Execute declared multi-step API test scenarios against an MCP test suite using its parent profile hidden base URL and credentials. Returns a compact diagnostic summary and a link to the full portal report.',
      inputSchema: {
        suiteId: z.string().describe('The MCP test suite ID from list_mcp_suites'),
        scenarios: z.array(scenarioSchema).min(1).max(25)
      }
    },
    async ({ suiteId, scenarios }) => {
      try {
        const suite = testSuiteService.getSuite(suiteId, userId)
        if (!suite) {
          return {
            isError: true,
            content: [{ type: 'text', text: `Test suite "${suiteId}" not found.` }]
          }
        }
        if (suite.mode !== 'mcp') {
          return {
            isError: true,
            content: [{ type: 'text', text: `Test suite "${suite.name}" is a manual suite, not an MCP suite.` }]
          }
        }

        const allowedEndpoints = testSuiteService.parseAllowedEndpoints(suite.allowedEndpointsJson)
        const result = await testRunnerService.runScenarios(
          suite.profileId,
          userId,
          scenarios as TestScenarioInput[],
          'mcp',
          portalBaseUrl,
          allowedEndpoints,
          suite.id
        )
        return {
          content: [{ type: 'text', text: JSON.stringify(result.diagnostic, null, 2) }]
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err)
        return {
          isError: true,
          content: [{ type: 'text', text: message }]
        }
      }
    }
  )

  server.registerTool(
    'get_uncovered_endpoints',
    {
      description:
        'List endpoints in the MCP suite scope that have not yet been exercised by any saved suite scenario or recent test run under the parent profile.',
      inputSchema: {
        suiteId: z.string().describe('The MCP test suite ID from list_mcp_suites')
      }
    },
    async ({ suiteId }) => {
      const suite = testSuiteService.getSuite(suiteId, userId)
      if (!suite) {
        return {
          isError: true,
          content: [{ type: 'text', text: `Test suite "${suiteId}" not found.` }]
        }
      }
      if (suite.mode !== 'mcp') {
        return {
          isError: true,
          content: [{ type: 'text', text: `Test suite "${suite.name}" is a manual suite, not an MCP suite.` }]
        }
      }

      const profile = testProfileService.getProfileWithAuth(suite.profileId, userId)
      if (!profile) {
        return {
          isError: true,
          content: [{ type: 'text', text: `Parent test profile "${suite.profileId}" not found.` }]
        }
      }

      const spec = await testRunnerService.loadSpecForProfile(profile.specId, userId)
      if (!spec) {
        return {
          isError: true,
          content: [{ type: 'text', text: `OpenAPI spec "${profile.specId}" not found.` }]
        }
      }

      const allowed = testSuiteService.parseAllowedEndpoints(suite.allowedEndpointsJson)
      const scopedEndpoints =
        allowed.length === 0
          ? spec.endpoints
          : spec.endpoints.filter((ep) =>
              allowed.some(
                (a) => a.method.toUpperCase() === ep.method.toUpperCase() && a.path === ep.path
              )
            )

      const coveredKeys = new Set<string>()
      for (const s of testSuiteService.listSuites(userId, profile.id)) {
        for (const scenario of testSuiteService.parseScenarios(s.scenariosJson)) {
          for (const step of scenario.steps) {
            coveredKeys.add(`${step.method.toUpperCase()} ${step.path}`)
          }
        }
      }
      for (const run of testSuiteService.listRuns(userId, profile.id)) {
        for (const sc of testSuiteService.parseScenarios(run.scenariosJson)) {
          for (const st of sc.steps) {
            coveredKeys.add(`${st.method.toUpperCase()} ${st.path}`)
          }
        }
      }

      const uncovered = scopedEndpoints
        .filter((ep) => !coveredKeys.has(`${ep.method.toUpperCase()} ${ep.path}`))
        .map((ep) => ({
          method: ep.method,
          path: ep.path,
          summary: ep.summary || ''
        }))

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                suiteId: suite.id,
                profileId: profile.id,
                totalScoped: scopedEndpoints.length,
                coveredCount: scopedEndpoints.length - uncovered.length,
                uncoveredCount: uncovered.length,
                uncoveredEndpoints: uncovered
              },
              null,
              2
            )
          }
        ]
      }
    }
  )

  return server
}

mcpApp.all('/mcp', async (c) => {
  const authHeader = c.req.header('authorization') || ''
  const match = authHeader.match(/^Bearer\s+(.+)$/i)
  const rawToken = match ? match[1].trim() : ''

  if (!rawToken) {
    return c.json({ error: 'Missing Authorization: Bearer <mcp_token> header.' }, 401)
  }

  const user = mcpTokenService.verifyToken(rawToken)
  if (!user) {
    return c.json({ error: 'Invalid or revoked MCP access token.' }, 401)
  }

  const portalOrigin = new URL(c.req.url).origin
  const server = createPortalMcpServer(user.id, portalOrigin)
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined
  })

  await server.connect(transport)
  return transport.handleRequest(c.req.raw)
})
