import { jsx } from 'hono/jsx'
import { TestRunRecord, TestSuiteRecord } from '../db/schema'
import { SpecSummary } from '../types/openapi'
import { TestProfileView, TestScenarioInput } from '../types/testing'
import { IconCheck, IconPlus, IconTrash, IconLock, IconPlay, IconList } from './icons'
import { TestSuiteBuilder } from './test-suite-builder'
import {
  PageShell,
  Card,
  CardBody,
  CardTable,
  CardEmptyState,
  FormRow,
  FormField,
  FormActions
} from './ui-kit'

export interface SpecEndpointsMap {
  [specId: string]: Array<{ method: string; path: string; summary?: string; defaultStatus?: number }>
}

export interface TestProfilesPageProps {
  profiles: TestProfileView[]
  specs: SpecSummary[]
  specEndpoints: SpecEndpointsMap
  suites: TestSuiteRecord[]
  recentRuns: TestRunRecord[]
  editingProfile?: TestProfileView | null
  editingSuite?: TestSuiteRecord | null
  isCreatingProfile?: boolean
  isCreatingSuite?: boolean
  defaultSuiteProfileId?: string
  initialTab?: 'profiles' | 'history'
  errorMessage?: string
}

interface BuilderStepDraft {
  name: string
  method: string
  path: string
  expectedStatusText: string
  skipAuth: boolean
  validateSchema: boolean
  pathParamsText: string
  queryParamsText: string
  headersText: string
  captureText: string
  assertionsText: string
  bodyText: string
  _expanded: boolean
}

interface BuilderScenarioDraft {
  name: string
  description: string
  steps: BuilderStepDraft[]
}

function safeJson(val: unknown): string {
  return JSON.stringify(val).replace(/`/g, '\\`').replace(/\$\{/g, '\\${')
}

function toBuilderScenarios(suite?: TestSuiteRecord | null): BuilderScenarioDraft[] {
  if (!suite) return []
  try {
    const parsed = JSON.parse(suite.scenariosJson) as TestScenarioInput[]
    if (!Array.isArray(parsed) || parsed.length === 0) return []
    return parsed.map((sc) => ({
      name: sc.name || '',
      description: sc.description || '',
      steps: (sc.steps || []).map((st) => ({
        name: st.name || '',
        method: (st.method || 'GET').toUpperCase(),
        path: st.path || '/',
        expectedStatusText: Array.isArray(st.expectedStatus)
          ? st.expectedStatus.join(', ')
          : String(st.expectedStatus ?? 200),
        skipAuth: Boolean(st.skipAuth),
        validateSchema: st.validateSchema !== false,
        pathParamsText: st.pathParams ? JSON.stringify(st.pathParams) : '',
        queryParamsText: st.queryParams ? JSON.stringify(st.queryParams) : '',
        headersText: st.headers ? JSON.stringify(st.headers) : '',
        captureText: st.capture ? JSON.stringify(st.capture) : '',
        assertionsText: st.assertions && st.assertions.length > 0 ? JSON.stringify(st.assertions) : '',
        bodyText:
          st.body !== undefined && st.body !== null
            ? typeof st.body === 'string'
              ? st.body
              : JSON.stringify(st.body, null, 2)
            : '',
        _expanded: Boolean(
          st.skipAuth ||
            st.pathParams ||
            st.queryParams ||
            st.headers ||
            st.capture ||
            (st.assertions && st.assertions.length > 0) ||
            st.body !== undefined
        )
      }))
    }))
  } catch {
    return []
  }
}

export function TestProfilesPage({
  profiles,
  specs,
  specEndpoints,
  suites,
  recentRuns,
  editingProfile,
  editingSuite,
  isCreatingProfile = false,
  isCreatingSuite = false,
  defaultSuiteProfileId = '',
  initialTab = 'profiles',
  errorMessage
}: TestProfilesPageProps) {
  const isProfileFormOpen = Boolean(editingProfile || isCreatingProfile)
  const isSuiteFormOpen = Boolean(!isProfileFormOpen && (editingSuite || isCreatingSuite))
  const isFormOpen = isProfileFormOpen || isSuiteFormOpen
  const profileNameMap = new Map(profiles.map((p) => [p.id, p.name]))
  const suiteNameMap = new Map(suites.map((s) => [s.id, s.name]))
  const specTitleMap = new Map(specs.map((s) => [s.id, `${s.title} v${s.version}`]))

  const suitesByProfile = new Map<string, TestSuiteRecord[]>()
  for (const s of suites) {
    const list = suitesByProfile.get(s.profileId) || []
    list.push(s)
    suitesByProfile.set(s.profileId, list)
  }

  const initialSpecId = editingProfile?.specId || specs[0]?.id || ''
  const initialAuthType = editingProfile?.authType || 'none'

  const profilesMeta = profiles.map((p) => ({
    id: p.id,
    specId: p.specId
  }))

  const initialSuiteProfileId = editingSuite?.profileId || defaultSuiteProfileId || profiles[0]?.id || ''
  const initialSuiteMode = editingSuite?.mode === 'mcp' ? 'mcp' : 'manual'
  let initialSuiteAllowed: string[] = []
  if (editingSuite?.allowedEndpointsJson) {
    try {
      const parsedAllowed = JSON.parse(editingSuite.allowedEndpointsJson) as Array<{ method: string; path: string }>
      if (Array.isArray(parsedAllowed)) {
        initialSuiteAllowed = parsedAllowed.map((e) => `${e.method.toUpperCase()} ${e.path}`)
      }
    } catch {
      initialSuiteAllowed = []
    }
  }

  const parsedDrafts = toBuilderScenarios(editingSuite)
  const firstProfileEndpoints =
    specEndpoints[profiles.find((p) => p.id === initialSuiteProfileId)?.specId || ''] || []
  const defaultFirstEp = firstProfileEndpoints[0] || { method: 'GET', path: '/', defaultStatus: 200 }

  const initialSuiteScenarios: BuilderScenarioDraft[] =
    parsedDrafts.length > 0
      ? parsedDrafts
      : [
          {
            name: 'Happy Path',
            description: '',
            steps: [
              {
                name: '',
                method: defaultFirstEp.method,
                path: defaultFirstEp.path,
                expectedStatusText: String(defaultFirstEp.defaultStatus || 200),
                skipAuth: false,
                validateSchema: true,
                pathParamsText: '',
                queryParamsText: '',
                headersText: '',
                captureText: '',
                assertionsText: '',
                bodyText: '',
                _expanded: false
              }
            ]
          }
        ]

  const endpointsJson = safeJson(specEndpoints)
  const profilesMetaJson = safeJson(profilesMeta)
  const suiteScenariosJson = safeJson(initialSuiteScenarios)
  const suiteAllowedJson = safeJson(initialSuiteAllowed)
  const suiteNameJson = safeJson(editingSuite?.name || '')

  const alpineState = `{
    activeTab: '${initialTab}',
    showForm: ${isProfileFormOpen ? 'true' : 'false'},
    selectedSpecId: '${initialSpecId}',
    authType: '${initialAuthType}',
    allEndpointsMap: ${endpointsJson},
    profilesMeta: ${profilesMetaJson},
    showSuiteForm: ${isSuiteFormOpen ? 'true' : 'false'},
    suiteName: ${suiteNameJson},
    suiteProfileId: '${initialSuiteProfileId}',
    suiteMode: '${initialSuiteMode}',
    suiteAllowedEndpoints: ${suiteAllowedJson},
    suiteScenarios: ${suiteScenariosJson},
    suiteJsonMode: false,
    suiteJsonDraft: '',
    suiteBuilderError: '',
    get suiteProfileAllEndpoints() {
      const prof = this.profilesMeta.find(p => p.id === this.suiteProfileId);
      if (!prof) return [];
      return this.allEndpointsMap[prof.specId] || [];
    },
    get serializedScenarios() {
      if (this.suiteMode === 'mcp') return '[]';
      return JSON.stringify(this.buildCleanScenarios());
    },
    selectAllSuiteEndpoints() {
      this.suiteAllowedEndpoints = this.suiteProfileAllEndpoints.map(e => e.method.toUpperCase() + ' ' + e.path);
    },
    clearSuiteEndpoints() {
      this.suiteAllowedEndpoints = [];
    },
    openSuiteForProfile(profileId) {
      this.suiteProfileId = profileId;
      this.suiteMode = 'manual';
      this.suiteName = '';
      this.suiteAllowedEndpoints = [];
      this.suiteBuilderError = '';
      this.suiteJsonMode = false;
      this.suiteScenarios = [{
        name: 'Happy Path',
        description: '',
        steps: [this.createDefaultStep()]
      }];
      this.showForm = false;
      this.showSuiteForm = true;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    createDefaultStep() {
      const firstEp = this.suiteProfileAllEndpoints[0] || { method: 'GET', path: '/', defaultStatus: 200 };
      return {
        name: '',
        method: firstEp.method,
        path: firstEp.path,
        expectedStatusText: String(firstEp.defaultStatus || 200),
        skipAuth: false,
        validateSchema: true,
        pathParamsText: '',
        queryParamsText: '',
        headersText: '',
        captureText: '',
        assertionsText: '',
        bodyText: '',
        _expanded: false
      };
    },
    addScenario() {
      this.suiteScenarios.push({
        name: 'Scenario ' + (this.suiteScenarios.length + 1),
        description: '',
        steps: [this.createDefaultStep()]
      });
    },
    removeScenario(sIdx) {
      if (this.suiteScenarios.length > 1) {
        this.suiteScenarios.splice(sIdx, 1);
      }
    },
    addStep(sIdx) {
      this.suiteScenarios[sIdx].steps.push(this.createDefaultStep());
    },
    removeStep(sIdx, stIdx) {
      if (this.suiteScenarios[sIdx].steps.length > 1) {
        this.suiteScenarios[sIdx].steps.splice(stIdx, 1);
      }
    },
    applyEndpointToStep(sIdx, stIdx, value) {
      if (!value) return;
      const spaceIdx = value.indexOf(' ');
      if (spaceIdx <= 0) return;
      const method = value.slice(0, spaceIdx);
      const path = value.slice(spaceIdx + 1);
      const step = this.suiteScenarios[sIdx].steps[stIdx];
      step.method = method;
      step.path = path;
      const match = this.suiteProfileAllEndpoints.find(e => e.method === method && e.path === path);
      if (match && match.defaultStatus) {
        step.expectedStatusText = String(match.defaultStatus);
      }
    },
    parseStatusList(text) {
      const nums = String(text || '200')
        .split(',')
        .map(s => parseInt(s.trim(), 10))
        .filter(n => !Number.isNaN(n));
      if (nums.length === 0) return 200;
      return nums.length === 1 ? nums[0] : nums;
    },
    parseOptionalJsonObject(text) {
      const trimmed = (text || '').trim();
      if (!trimmed) return undefined;
      return JSON.parse(trimmed);
    },
    parseOptionalBody(text) {
      const trimmed = (text || '').trim();
      if (!trimmed) return undefined;
      try {
        return JSON.parse(trimmed);
      } catch {
        return text;
      }
    },
    buildCleanScenarios() {
      return this.suiteScenarios.map(sc => ({
        name: (sc.name || '').trim() || 'Untitled Scenario',
        ...(sc.description && sc.description.trim() ? { description: sc.description.trim() } : {}),
        steps: (sc.steps || []).map(st => {
          const out = {
            ...(st.name && st.name.trim() ? { name: st.name.trim() } : {}),
            method: (st.method || 'GET').toUpperCase(),
            path: st.path || '/',
            expectedStatus: this.parseStatusList(st.expectedStatusText),
            validateSchema: st.validateSchema !== false
          };
          if (st.skipAuth) out.skipAuth = true;
          const pp = this.parseOptionalJsonObject(st.pathParamsText);
          if (pp) out.pathParams = pp;
          const qp = this.parseOptionalJsonObject(st.queryParamsText);
          if (qp) out.queryParams = qp;
          const hdrs = this.parseOptionalJsonObject(st.headersText);
          if (hdrs) out.headers = hdrs;
          const cap = this.parseOptionalJsonObject(st.captureText);
          if (cap) out.capture = cap;
          const asserts = this.parseOptionalJsonObject(st.assertionsText);
          if (Array.isArray(asserts) && asserts.length > 0) out.assertions = asserts;
          const bodyVal = this.parseOptionalBody(st.bodyText);
          if (bodyVal !== undefined) out.body = bodyVal;
          return out;
        })
      }));
    },
    fromCleanScenarios(list) {
      return list.map(sc => ({
        name: sc.name || '',
        description: sc.description || '',
        steps: (sc.steps || []).map(st => ({
          name: st.name || '',
          method: (st.method || 'GET').toUpperCase(),
          path: st.path || '/',
          expectedStatusText: Array.isArray(st.expectedStatus) ? st.expectedStatus.join(', ') : String(st.expectedStatus ?? 200),
          skipAuth: Boolean(st.skipAuth),
          validateSchema: st.validateSchema !== false,
          pathParamsText: st.pathParams ? JSON.stringify(st.pathParams) : '',
          queryParamsText: st.queryParams ? JSON.stringify(st.queryParams) : '',
          headersText: st.headers ? JSON.stringify(st.headers) : '',
          captureText: st.capture ? JSON.stringify(st.capture) : '',
          assertionsText: Array.isArray(st.assertions) && st.assertions.length > 0 ? JSON.stringify(st.assertions) : '',
          bodyText: st.body !== undefined && st.body !== null ? (typeof st.body === 'string' ? st.body : JSON.stringify(st.body, null, 2)) : '',
          _expanded: Boolean(st.skipAuth || st.pathParams || st.queryParams || st.headers || st.capture || (Array.isArray(st.assertions) && st.assertions.length > 0) || st.body !== undefined)
        }))
      }));
    },
    toggleSuiteJsonMode() {
      this.suiteBuilderError = '';
      if (!this.suiteJsonMode) {
        try {
          this.suiteJsonDraft = JSON.stringify(this.buildCleanScenarios(), null, 2);
          this.suiteJsonMode = true;
        } catch (err) {
          this.suiteBuilderError = 'Fix invalid JSON in step fields before switching to JSON Editor.';
        }
      } else {
        try {
          const parsed = JSON.parse(this.suiteJsonDraft || '[]');
          if (!Array.isArray(parsed) || parsed.length === 0) {
            this.suiteBuilderError = 'Scenarios JSON must be a non-empty array.';
            return;
          }
          this.suiteScenarios = this.fromCleanScenarios(parsed);
          this.suiteJsonMode = false;
        } catch {
          this.suiteBuilderError = 'Invalid JSON syntax in Scenarios JSON.';
        }
      }
    },
    prepareSuiteSubmit(e) {
      this.suiteBuilderError = '';
      if (this.suiteMode === 'mcp') return;
      if (this.suiteJsonMode) {
        try {
          const parsed = JSON.parse(this.suiteJsonDraft || '[]');
          if (!Array.isArray(parsed) || parsed.length === 0) {
            this.suiteBuilderError = 'Scenarios JSON must be a non-empty array.';
            e.preventDefault();
            return;
          }
          this.suiteScenarios = this.fromCleanScenarios(parsed);
        } catch {
          this.suiteBuilderError = 'Invalid JSON syntax in Scenarios JSON.';
          e.preventDefault();
          return;
        }
      }
      try {
        this.buildCleanScenarios();
      } catch {
        this.suiteBuilderError = 'One of the step JSON fields (Params, Headers, or Capture) contains invalid JSON.';
        e.preventDefault();
      }
    }
  }`

  const headerActions = (
    <>
      <a href="/settings?tab=mcp" class="btn btn-secondary btn-sm">
        <IconLock width={13} height={13} />
        <span>MCP Tokens</span>
      </a>
      {initialTab === 'profiles' && !isFormOpen && (
        <a href="/tests?tab=profiles&newProfile=1" class="btn btn-primary btn-sm">
          <IconPlus width={13} height={13} />
          <span>New Test Profile</span>
        </a>
      )}
      {isFormOpen && (
        <a href="/tests?tab=profiles" class="btn btn-secondary btn-sm">
          <span>← Back to Profiles</span>
        </a>
      )}
    </>
  )

  return (
    <PageShell
      title="Test Suites & Profiles"
      icon={<IconPlay width={18} height={18} />}
      actions={headerActions}
      xData={alpineState}
    >
      {errorMessage && (
        <div class="alert-error tests-alert">
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Horizontal Tab Navigation */}
      <nav class="settings-tabs" aria-label="Test Suites Tabs">
        <a
          href="/tests?tab=profiles"
          class={`settings-tab-btn ${initialTab === 'profiles' ? 'active' : ''}`}
        >
          <span>Test Profiles</span>
        </a>
        <a
          href="/tests?tab=history"
          class={`settings-tab-btn ${initialTab === 'history' ? 'active' : ''}`}
        >
          <span>Run History</span>
        </a>
      </nav>

      {/* ─── TAB 1: Test Profiles & Their Test Suites ─── */}
      <div x-show="activeTab === 'profiles'" class="settings-section">
        <TestSuiteBuilder profiles={profiles} editingSuite={editingSuite} />
        {/* Create / Edit Test Profile Form */}
        <Card
          title={editingProfile ? `Edit Profile: ${editingProfile.name}` : 'Create Test Profile'}
          description="Configure the target server URL and hidden authentication credentials for a specification."
          xShow="showForm"
          xCloak
        >
          <CardBody>
            <form
              method="post"
              action={editingProfile ? `/tests/profiles/${editingProfile.id}` : '/tests/profiles'}
              class="ui-form-stack"
              autocomplete="off"
            >
              <FormRow>
                <FormField label="Profile Name" htmlFor="profile-name">
                  <input
                    id="profile-name"
                    name="name"
                    type="text"
                    class="input"
                    required
                  placeholder="e.g. Orders Local Dev"
                  value={editingProfile?.name || ''}
                />
              </FormField>

              <FormField label="OpenAPI Specification" htmlFor="profile-spec">
                <select
                  id="profile-spec"
                  name="specId"
                  class="select"
                  required
                  x-model="selectedSpecId"
                  x-on:change="selectedEndpoints = []"
                >
                  {specs.length === 0 && <option value="">No specs uploaded</option>}
                  {specs.map((s) => (
                    <option value={s.id} selected={s.id === initialSpecId}>
                      {s.title} (v{s.version})
                    </option>
                  ))}
                </select>
              </FormField>
            </FormRow>

            <FormRow>
              <FormField label="Target Base URL" htmlFor="profile-base-url" hint="Hidden from LLM">
                <input
                  id="profile-base-url"
                  name="baseUrl"
                  type="url"
                  class="input font-mono"
                  required
                  placeholder="http://localhost:3000"
                  value={editingProfile?.baseUrl || ''}
                />
              </FormField>

              <FormField label="Target Auth Type" htmlFor="profile-auth-type" hint="Hidden from LLM">
                <select
                  id="profile-auth-type"
                  name="authType"
                  class="select"
                  x-model="authType"
                >
                  <option value="none">None (Public)</option>
                  <option value="bearer">Bearer Token</option>
                  <option value="apiKey">API Key</option>
                  <option value="basic">Basic Auth</option>
                </select>
              </FormField>
            </FormRow>

            {/* Auth Secret Fields */}
            <div class="tests-auth-fields" x-show="authType !== 'none'" x-cloak>
              <FormField
                label="Bearer Token"
                htmlFor="auth-bearer-token"
                xShow="authType === 'bearer'"
              >
                <input
                  id="auth-bearer-token"
                  name="token"
                  type="password"
                  class="input font-mono"
                  autocomplete="new-password"
                  placeholder={editingProfile ? 'Leave blank to keep existing token' : 'Paste secret Bearer token'}
                />
              </FormField>

              <FormRow xShow="authType === 'apiKey'">
                <FormField label="Key / Header Name" htmlFor="auth-apikey-name">
                  <input
                    id="auth-apikey-name"
                    name="apiKeyName"
                    type="text"
                    class="input"
                    placeholder="X-API-Key"
                  />
                </FormField>
                <FormField label="Location" htmlFor="auth-apikey-in">
                  <select id="auth-apikey-in" name="apiKeyIn" class="select">
                    <option value="header">Header</option>
                    <option value="query">Query Parameter</option>
                  </select>
                </FormField>
              </FormRow>

              <FormField
                label="API Key Value"
                htmlFor="auth-apikey-value"
                xShow="authType === 'apiKey'"
              >
                <input
                  id="auth-apikey-value"
                  name="apiKeyValue"
                  type="password"
                  class="input font-mono"
                  autocomplete="new-password"
                  placeholder={editingProfile ? 'Leave blank to keep existing key' : 'Secret API key'}
                />
              </FormField>

              <FormRow xShow="authType === 'basic'">
                <FormField label="Username" htmlFor="auth-basic-user">
                  <input id="auth-basic-user" name="username" type="text" class="input" />
                </FormField>
                <FormField label="Password" htmlFor="auth-basic-pass">
                  <input
                    id="auth-basic-pass"
                    name="password"
                    type="password"
                    class="input font-mono"
                    autocomplete="new-password"
                    placeholder={editingProfile ? 'Leave blank to keep existing password' : 'Secret password'}
                  />
                </FormField>
              </FormRow>
            </div>

            <FormActions>
              <button type="submit" class="btn btn-primary btn-sm">
                <IconCheck width={13} height={13} />
                <span>{editingProfile ? 'Update Profile' : 'Save Profile'}</span>
              </button>
              <a href="/tests?tab=profiles" class="btn btn-secondary btn-sm">
                <span>Cancel</span>
              </a>
            </FormActions>
          </form>
        </CardBody>
      </Card>

      {/* Configured Test Profiles (hidden while creating/editing a profile or suite) */}
      <div class="settings-section" x-show="!showForm && !showSuiteForm">
      {profiles.length === 0 ? (
        <Card title="Configured Test Profiles">
          <CardEmptyState message="No test profiles yet. Create one to configure your target Base URL and credentials." />
        </Card>
      ) : (
        profiles.map((p) => {
          const profileSuites = suitesByProfile.get(p.id) || []
          const profileActions = (
            <div class="tests-row-actions">
              <a href={`/tests/profiles/${p.id}`} class="btn btn-secondary btn-xs">
                <span>View</span>
              </a>
              <a
                href={`/tests?tab=profiles&newSuite=1&profileId=${p.id}`}
                class="btn btn-primary btn-xs"
              >
                <IconPlus width={11} height={11} />
                <span>Add Suite</span>
              </a>
              <a href={`/tests?tab=profiles&edit=${p.id}`} class="btn btn-secondary btn-xs">
                <span>Edit Profile</span>
              </a>
              <form method="post" action={`/tests/profiles/${p.id}/delete`} class="tests-inline-form">
                <button type="submit" class="btn btn-danger btn-xs" title="Delete profile">
                  <IconTrash width={12} height={12} />
                </button>
              </form>
            </div>
          )

          return (
            <Card
              key={p.id}
              title={<a href={`/tests/profiles/${p.id}`} class="tests-title-link">{p.name}</a>}
              description={`${specTitleMap.get(p.specId) || p.specId} · ${p.baseUrl} · ${p.authType.toUpperCase()}`}
              actions={profileActions}
            >
              {profileSuites.length === 0 ? (
                <CardEmptyState message='No test suites under this profile yet. Click "Add Suite" to create a Manual or MCP suite.' />
              ) : (
                <CardTable
                  headers={[
                    { label: 'Suite Name' },
                    { label: 'Type' },
                    { label: 'Scope / Scenarios' },
                    { label: 'Updated' },
                    { label: 'Actions', alignRight: true }
                  ]}
                >
                  {profileSuites.map((s) => {
                    const isMcp = s.mode === 'mcp'
                    let scopeLabel = ''
                    if (isMcp) {
                      let allowedCount = 0
                      try {
                        const parsed = JSON.parse(s.allowedEndpointsJson || '[]') as unknown[]
                        allowedCount = Array.isArray(parsed) ? parsed.length : 0
                      } catch {
                        allowedCount = 0
                      }
                      scopeLabel = allowedCount === 0 ? 'All endpoints' : `${allowedCount} allowed`
                    } else {
                      let scenarioCount = 0
                      try {
                        const parsed = JSON.parse(s.scenariosJson) as unknown[]
                        scenarioCount = Array.isArray(parsed) ? parsed.length : 0
                      } catch {
                        scenarioCount = 0
                      }
                      scopeLabel = `${scenarioCount} scenario(s)`
                    }
                    return (
                      <tr>
                        <td>
                          <a href={`/tests/suites/${s.id}`} class="tests-title-link font-semibold text-main">
                            {s.name}
                          </a>
                        </td>
                        <td>
                          <span class={`role-badge-mono ${isMcp ? 'badge-mcp-type' : ''}`}>
                            {isMcp ? 'MCP' : 'MANUAL'}
                          </span>
                        </td>
                        <td class="font-mono font-xs text-muted">{scopeLabel}</td>
                        <td class="font-mono font-sm text-muted">{new Date(s.updatedAt).toLocaleString()}</td>
                        <td class="text-right">
                          <div class="tests-row-actions">
                            <a href={`/tests/suites/${s.id}`} class="btn btn-secondary btn-xs">
                              <span>View</span>
                            </a>
                            {!isMcp && (
                              <form method="post" action={`/tests/suites/${s.id}/run`} class="tests-inline-form">
                                <button type="submit" class="btn btn-primary btn-xs">
                                  <IconPlay width={11} height={11} />
                                  <span>Run</span>
                                </button>
                              </form>
                            )}
                            <a href={`/tests?tab=profiles&editSuite=${s.id}`} class="btn btn-secondary btn-xs">
                              <span>Edit</span>
                            </a>
                            <form method="post" action={`/tests/suites/${s.id}/delete`} class="tests-inline-form">
                              <button type="submit" class="btn btn-danger btn-xs" title="Delete suite">
                                <IconTrash width={12} height={12} />
                              </button>
                            </form>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </CardTable>
              )}
            </Card>
          )
        })
      )}
      </div>
      </div>

      {/* ─── TAB 2: Run History ─── */}
      <div x-show="activeTab === 'history'" x-cloak class="settings-section">
        <Card title="Recent Test Runs">
        {recentRuns.length === 0 ? (
          <CardEmptyState message="No test runs recorded yet." />
        ) : (
          <CardTable
            headers={[
              { label: 'Run ID' },
              { label: 'Suite' },
              { label: 'Profile' },
              { label: 'Source' },
              { label: 'Result' },
              { label: 'Duration' },
              { label: 'Time' },
              { label: 'Report', alignRight: true }
            ]}
          >
            {recentRuns.map((r) => (
              <tr>
                <td>
                  <a href={`/reports/${r.id}`} class="tests-id-link">
                    <code class="font-mono font-xs">{r.id}</code>
                  </a>
                </td>
                <td class="font-sm">
                  {r.suiteId ? (
                    <a href={`/tests/suites/${r.suiteId}`} class="tests-title-link">
                      {suiteNameMap.get(r.suiteId) || r.suiteId}
                    </a>
                  ) : (
                    <span class="text-muted">—</span>
                  )}
                </td>
                <td class="font-sm">
                  <a href={`/tests/profiles/${r.profileId}`} class="tests-title-link">
                    {profileNameMap.get(r.profileId) || r.profileId}
                  </a>
                </td>
                <td>
                  <span class="role-badge-mono">{r.triggeredBy.toUpperCase()}</span>
                </td>
                <td>
                  <span class={r.failedCount === 0 ? 'status-pass-pill' : 'status-fail-pill'}>
                    {r.passedCount} passed / {r.failedCount} failed
                  </span>
                </td>
                <td class="font-mono font-sm text-muted">{r.durationMs}ms</td>
                <td class="font-mono font-sm text-muted">{new Date(r.createdAt).toLocaleString()}</td>
                <td class="text-right">
                  <a href={`/reports/${r.id}`} class="btn btn-secondary btn-xs">
                    <IconList width={11} height={11} />
                    <span>View Report</span>
                  </a>
                </td>
              </tr>
            ))}
          </CardTable>
        )}
        </Card>
      </div>
    </PageShell>
  )
}
