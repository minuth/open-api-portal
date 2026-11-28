import { Hono } from 'hono'
import { jsx } from 'hono/jsx'
import { Layout } from '../components/layout'
import { TestProfilesPage, SpecEndpointsMap } from '../components/test-profiles-page'
import { TestProfileDetailPage } from '../components/test-profile-detail-page'
import { TestSuiteDetailPage } from '../components/test-suite-detail-page'
import { TestReportPage } from '../components/test-report-page'
import { localStorageProvider, memoryStorageProvider, scmService } from '../services/storage-instances'
import { testProfileService } from '../services/test-profile-service'
import { testSuiteService } from '../services/test-suite-service'
import { testRunnerService } from '../services/test-runner-service'
import { mcpTokenService } from '../services/mcp-token-service'
import { userService } from '../services/user-service'
import { GitTokenRecord, UserRecord } from '../db/schema'
import {
  AllowedEndpointRef,
  ProfileAuthConfig,
  ProfileAuthType,
  ScenarioExecutionResult,
  TestScenarioInput
} from '../types/testing'

export const testsApp = new Hono()

function parseAllowedEndpointsInput(raw: unknown): AllowedEndpointRef[] {
  const items = Array.isArray(raw) ? raw : raw ? [raw] : []
  const refs: AllowedEndpointRef[] = []
  for (const item of items) {
    const str = String(item).trim()
    const spaceIdx = str.indexOf(' ')
    if (spaceIdx > 0) {
      refs.push({
        method: str.slice(0, spaceIdx).toUpperCase(),
        path: str.slice(spaceIdx + 1).trim()
      })
    }
  }
  return refs
}

function parseAuthConfigFromBody(body: Record<string, unknown>): ProfileAuthConfig {
  const type = (String(body.authType || 'none') as ProfileAuthType) || 'none'
  return {
    type,
    token: body.token ? String(body.token) : undefined,
    apiKeyName: body.apiKeyName ? String(body.apiKeyName) : undefined,
    apiKeyIn: body.apiKeyIn === 'query' ? 'query' : 'header',
    apiKeyValue: body.apiKeyValue ? String(body.apiKeyValue) : undefined,
    username: body.username ? String(body.username) : undefined,
    password: body.password ? String(body.password) : undefined
  }
}

async function loadLayoutData(currentUser: UserRecord) {
  const localSpecs = await localStorageProvider.listSpecs(currentUser.id)
  const memorySpecs = await memoryStorageProvider.listSpecs(currentUser.id)
  const allSpecs = [...localSpecs, ...memorySpecs]

  let tokens: GitTokenRecord[] = []
  try {
    tokens = scmService.listTokens()
  } catch {
    tokens = []
  }

  let allUsers: UserRecord[] = []
  if (currentUser.role === 'admin') {
    try {
      allUsers = userService.listUsers()
    } catch {
      allUsers = []
    }
  }

  return { allSpecs, tokens, allUsers }
}

testsApp.get('/tests', async (c) => {
  const currentUser = c.get('user')
  if (!currentUser) return c.redirect('/login')

  const editId = c.req.query('edit')
  const editSuiteId = c.req.query('editSuite')
  const newProfile = c.req.query('newProfile') === '1'
  const newSuite = c.req.query('newSuite') === '1'
  const defaultSuiteProfileId = c.req.query('profileId') || ''
  const tabParam = c.req.query('tab')
  const errorMessage = c.req.query('error')
  const { allSpecs, tokens, allUsers } = await loadLayoutData(currentUser)

  const specEndpoints: SpecEndpointsMap = {}
  for (const s of allSpecs) {
    const doc = await testRunnerService.loadSpecForProfile(s.id, currentUser.id)
    if (doc) {
      specEndpoints[s.id] = doc.endpoints.map((ep) => {
        const firstSuccess = ep.responses.find((r) => /^2\d\d$/.test(r.statusCode))
        const defaultStatus = firstSuccess ? parseInt(firstSuccess.statusCode, 10) : 200
        return {
          method: ep.method.toUpperCase(),
          path: ep.path,
          summary: ep.summary,
          defaultStatus
        }
      })
    }
  }

  const profiles = testProfileService.listProfiles(currentUser.id)
  const suites = testSuiteService.listSuites(currentUser.id)
  const recentRuns = testSuiteService.listRuns(currentUser.id)
  const editingProfile = editId ? profiles.find((p) => p.id === editId) || null : null
  const editingSuite = editSuiteId ? suites.find((s) => s.id === editSuiteId) || null : null

  let initialTab: 'profiles' | 'history' = 'profiles'
  if (tabParam === 'history') {
    initialTab = 'history'
  }

  return c.html(
    <Layout
      title="Test Suites & Profiles - Open API Portal"
      user={currentUser}
      tokens={tokens}
      allUsers={allUsers}
      allSpecs={allSpecs}
    >
      <TestProfilesPage
        profiles={profiles}
        specs={allSpecs}
        specEndpoints={specEndpoints}
        suites={suites}
        recentRuns={recentRuns}
        editingProfile={editingProfile}
        editingSuite={editingSuite}
        isCreatingProfile={newProfile}
        isCreatingSuite={newSuite}
        defaultSuiteProfileId={defaultSuiteProfileId}
        initialTab={initialTab}
        errorMessage={errorMessage}
      />
    </Layout>
  )
})

testsApp.post('/tests/profiles', async (c) => {
  const currentUser = c.get('user')
  if (!currentUser) return c.redirect('/login')

  const body = await c.req.parseBody({ all: true })
  const name = String(body.name || '').trim()
  const specId = String(body.specId || '').trim()
  const baseUrl = String(body.baseUrl || '').trim()

  if (!name || !specId || !baseUrl) {
    return c.redirect('/tests?tab=profiles&error=Name%2C+Spec%2C+and+Base+URL+are+required')
  }

  testProfileService.createProfile(currentUser.id, {
    name,
    specId,
    baseUrl,
    authConfig: parseAuthConfigFromBody(body),
    allowedEndpoints: parseAllowedEndpointsInput(body.allowedEndpoints),
    mcpEnabled: body.mcpEnabled === '1'
  })

  return c.redirect('/tests?tab=profiles')
})

testsApp.post('/tests/profiles/:id', async (c) => {
  const currentUser = c.get('user')
  if (!currentUser) return c.redirect('/login')

  const profileId = c.req.param('id')
  const body = await c.req.parseBody({ all: true })
  const name = String(body.name || '').trim()
  const specId = String(body.specId || '').trim()
  const baseUrl = String(body.baseUrl || '').trim()

  if (!name || !specId || !baseUrl) {
    return c.redirect(`/tests?tab=profiles&edit=${encodeURIComponent(profileId)}&error=Required+fields+missing`)
  }

  testProfileService.updateProfile(profileId, currentUser.id, {
    name,
    specId,
    baseUrl,
    authConfig: parseAuthConfigFromBody(body),
    allowedEndpoints: parseAllowedEndpointsInput(body.allowedEndpoints),
    mcpEnabled: body.mcpEnabled === '1'
  })

  return c.redirect('/tests?tab=profiles')
})

testsApp.post('/tests/profiles/:id/toggle-mcp', async (c) => {
  const currentUser = c.get('user')
  if (!currentUser) return c.redirect('/login')

  const profileId = c.req.param('id')
  const body = await c.req.parseBody()
  testProfileService.toggleMcp(profileId, currentUser.id, body.enabled === '1')
  return c.redirect('/tests?tab=profiles')
})

testsApp.post('/tests/profiles/:id/delete', async (c) => {
  const currentUser = c.get('user')
  if (!currentUser) return c.redirect('/login')

  testProfileService.deleteProfile(c.req.param('id'), currentUser.id)
  return c.redirect('/tests?tab=profiles')
})

testsApp.get('/tests/profiles/:id', async (c) => {
  const currentUser = c.get('user')
  if (!currentUser) return c.redirect('/login')

  const profileId = c.req.param('id')
  const profile = testProfileService.listProfiles(currentUser.id).find((p) => p.id === profileId)
  if (!profile) {
    return c.redirect('/tests?tab=profiles&error=Profile+not+found')
  }

  const { allSpecs, tokens, allUsers } = await loadLayoutData(currentUser)
  const specSummary = allSpecs.find((s) => s.id === profile.specId)
  const specTitle = specSummary ? `${specSummary.title} v${specSummary.version}` : profile.specId
  const parsedSpec = await testRunnerService.loadSpecForProfile(profile.specId, currentUser.id)
  const suites = testSuiteService.listSuites(currentUser.id, profile.id)
  const recentRuns = testSuiteService.listRuns(currentUser.id, profile.id)

  const coveredKeys = new Set<string>()
  for (const s of suites) {
    for (const sc of testSuiteService.parseScenarios(s.scenariosJson)) {
      for (const st of sc.steps) {
        coveredKeys.add(`${st.method.toUpperCase()} ${st.path}`)
      }
    }
  }
  for (const r of recentRuns) {
    for (const sc of testSuiteService.parseScenarios(r.scenariosJson)) {
      for (const st of sc.steps) {
        coveredKeys.add(`${st.method.toUpperCase()} ${st.path}`)
      }
    }
  }
  const specEndpoints = parsedSpec?.endpoints || []
  const uncoveredEndpoints = specEndpoints
    .filter((ep) => !coveredKeys.has(`${ep.method.toUpperCase()} ${ep.path}`))
    .map((ep) => ({
      method: ep.method,
      path: ep.path,
      summary: ep.summary || ''
    }))
  const coverage = {
    totalEndpoints: specEndpoints.length,
    coveredEndpoints: specEndpoints.length - uncoveredEndpoints.length,
    uncoveredEndpoints
  }

  return c.html(
    <Layout
      title={`${profile.name} - Open API Portal`}
      user={currentUser}
      tokens={tokens}
      allUsers={allUsers}
      allSpecs={allSpecs}
    >
      <TestProfileDetailPage
        profile={profile}
        specTitle={specTitle}
        suites={suites}
        recentRuns={recentRuns}
        coverage={coverage}
      />
    </Layout>
  )
})

testsApp.get('/tests/suites/:id', async (c) => {
  const currentUser = c.get('user')
  if (!currentUser) return c.redirect('/login')

  const suite = testSuiteService.getSuite(c.req.param('id'), currentUser.id)
  if (!suite) {
    return c.redirect('/tests?tab=profiles&error=Suite+not+found')
  }

  const { allSpecs, tokens, allUsers } = await loadLayoutData(currentUser)
  const profile = testProfileService.listProfiles(currentUser.id).find((p) => p.id === suite.profileId) || null
  const spec = profile ? allSpecs.find((s) => s.id === profile.specId) : undefined
  const specTitle = spec ? `${spec.title} v${spec.version}` : (profile?.specId || '')
  const scenarios = testSuiteService.parseScenarios(suite.scenariosJson)
  const allowedEndpoints = testSuiteService.parseAllowedEndpoints(suite.allowedEndpointsJson)
  const runs = testSuiteService.listRunsBySuite(currentUser.id, suite.id)

  return c.html(
    <Layout
      title={`${suite.name} - Open API Portal`}
      user={currentUser}
      tokens={tokens}
      allUsers={allUsers}
      allSpecs={allSpecs}
    >
      <TestSuiteDetailPage
        suite={suite}
        profile={profile}
        specTitle={specTitle}
        scenarios={scenarios}
        allowedEndpoints={allowedEndpoints}
        runs={runs}
      />
    </Layout>
  )
})

testsApp.post('/tests/suites', async (c) => {
  const currentUser = c.get('user')
  if (!currentUser) return c.redirect('/login')

  const body = await c.req.parseBody({ all: true })
  const name = String(body.name || '').trim()
  const profileId = String(body.profileId || '').trim()
  const mode = body.mode === 'mcp' ? 'mcp' : 'manual'
  const allowedEndpoints = parseAllowedEndpointsInput(body.allowedEndpoints)
  const scenarios =
    mode === 'mcp' ? [] : testSuiteService.parseScenarios(String(body.scenariosJson || '[]'))

  if (!name || !profileId || (mode === 'manual' && scenarios.length === 0)) {
    return c.redirect('/tests?tab=profiles&error=Suite+name%2C+profile%2C+and+at+least+one+scenario+are+required')
  }

  testSuiteService.createSuite(
    currentUser.id,
    profileId,
    name,
    scenarios as TestScenarioInput[],
    mode,
    allowedEndpoints
  )
  return c.redirect('/tests?tab=profiles')
})

testsApp.post('/tests/suites/:id', async (c) => {
  const currentUser = c.get('user')
  if (!currentUser) return c.redirect('/login')

  const suiteId = c.req.param('id')
  const body = await c.req.parseBody({ all: true })
  const name = String(body.name || '').trim()
  const profileId = String(body.profileId || '').trim()
  const mode = body.mode === 'mcp' ? 'mcp' : 'manual'
  const allowedEndpoints = parseAllowedEndpointsInput(body.allowedEndpoints)
  const scenarios =
    mode === 'mcp' ? [] : testSuiteService.parseScenarios(String(body.scenariosJson || '[]'))

  if (!name || !profileId || (mode === 'manual' && scenarios.length === 0)) {
    return c.redirect(
      `/tests?tab=profiles&editSuite=${encodeURIComponent(suiteId)}&error=Suite+name%2C+profile%2C+and+at+least+one+scenario+are+required`
    )
  }

  testSuiteService.updateSuite(
    suiteId,
    currentUser.id,
    profileId,
    name,
    scenarios as TestScenarioInput[],
    mode,
    allowedEndpoints
  )
  return c.redirect('/tests?tab=profiles')
})

testsApp.post('/tests/suites/:id/run', async (c) => {
  const currentUser = c.get('user')
  if (!currentUser) return c.redirect('/login')

  const suite = testSuiteService.getSuite(c.req.param('id'), currentUser.id)
  if (!suite) return c.redirect('/tests?error=Suite+not+found')

  const scenarios = testSuiteService.parseScenarios(suite.scenariosJson)
  const result = await testRunnerService.runScenarios(
    suite.profileId,
    currentUser.id,
    scenarios,
    'ui',
    new URL(c.req.url).origin,
    undefined,
    suite.id
  )

  return c.redirect(`/reports/${result.runRecord.id}`)
})

testsApp.post('/tests/suites/:id/delete', async (c) => {
  const currentUser = c.get('user')
  if (!currentUser) return c.redirect('/login')

  testSuiteService.deleteSuite(c.req.param('id'), currentUser.id)
  return c.redirect('/tests?tab=profiles')
})

testsApp.get('/reports/:runId', async (c) => {
  const currentUser = c.get('user')
  if (!currentUser) return c.redirect('/login')

  const runId = c.req.param('runId')
  const run = testSuiteService.getRun(runId, currentUser.id)
  if (!run) {
    return c.redirect('/tests?error=Report+not+found')
  }

  const { allSpecs, tokens, allUsers } = await loadLayoutData(currentUser)
  const profile = testProfileService.getProfileWithAuth(run.profileId, currentUser.id)
  const suite = run.suiteId ? testSuiteService.getSuite(run.suiteId, currentUser.id) : null
  let results: ScenarioExecutionResult[] = []
  try {
    results = JSON.parse(run.resultsJson) as ScenarioExecutionResult[]
  } catch {
    results = []
  }

  const savedSuccess = c.req.query('saved') === '1'

  return c.html(
    <Layout
      title={`Report ${run.id} - Open API Portal`}
      user={currentUser}
      tokens={tokens}
      allUsers={allUsers}
      allSpecs={allSpecs}
    >
      <TestReportPage
        run={run}
        profile={profile}
        suite={suite}
        results={results}
        savedSuccess={savedSuccess}
      />
    </Layout>
  )
})

testsApp.post('/reports/:runId/save-suite', async (c) => {
  const currentUser = c.get('user')
  if (!currentUser) return c.redirect('/login')

  const runId = c.req.param('runId')
  const body = await c.req.parseBody()
  const name = String(body.name || '').trim()

  testSuiteService.createSuiteFromRun(runId, currentUser.id, name)
  return c.redirect(`/reports/${encodeURIComponent(runId)}?saved=1`)
})

testsApp.post('/reports/:runId/rerun', async (c) => {
  const currentUser = c.get('user')
  if (!currentUser) return c.redirect('/login')

  const run = testSuiteService.getRun(c.req.param('runId'), currentUser.id)
  if (!run) return c.redirect('/tests?error=Report+not+found')

  const scenarios = testSuiteService.parseScenarios(run.scenariosJson)
  const suite = run.suiteId ? testSuiteService.getSuite(run.suiteId, currentUser.id) : null
  const allowedEndpoints =
    suite && suite.mode === 'mcp'
      ? testSuiteService.parseAllowedEndpoints(suite.allowedEndpointsJson)
      : undefined
  const result = await testRunnerService.runScenarios(
    run.profileId,
    currentUser.id,
    scenarios,
    'ui',
    new URL(c.req.url).origin,
    allowedEndpoints,
    run.suiteId || undefined
  )

  return c.redirect(`/reports/${result.runRecord.id}`)
})

testsApp.post('/api/tests/suites/:id/run', async (c) => {
  const authHeader = c.req.header('Authorization') || ''
  const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
  const tokenUser = rawToken ? mcpTokenService.verifyToken(rawToken) : null
  if (!tokenUser) {
    return c.json({ error: 'Unauthorized: missing or invalid Bearer token' }, 401)
  }

  const suite = testSuiteService.getSuite(c.req.param('id'), tokenUser.id)
  if (!suite) {
    return c.json({ error: 'Test suite not found' }, 404)
  }

  let scenarios: TestScenarioInput[]
  if (suite.mode === 'mcp') {
    let payload: { scenarios?: TestScenarioInput[] } = {}
    try {
      payload = (await c.req.json()) as { scenarios?: TestScenarioInput[] }
    } catch {
      return c.json({ error: 'MCP suite requires JSON body with { scenarios: [...] }' }, 400)
    }
    scenarios = Array.isArray(payload.scenarios) ? payload.scenarios : []
  } else {
    scenarios = testSuiteService.parseScenarios(suite.scenariosJson)
  }

  if (scenarios.length === 0) {
    return c.json({ error: 'No scenarios to execute' }, 400)
  }

  try {
    const allowedEndpoints =
      suite.mode === 'mcp'
        ? testSuiteService.parseAllowedEndpoints(suite.allowedEndpointsJson)
        : undefined
    const result = await testRunnerService.runScenarios(
      suite.profileId,
      tokenUser.id,
      scenarios,
      'mcp',
      new URL(c.req.url).origin,
      allowedEndpoints,
      suite.id
    )
    const passed = result.diagnostic.summary.failed === 0
    return c.json({ passed, ...result.diagnostic }, passed ? 200 : 422)
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    return c.json({ error: message }, 400)
  }
})
