import { jsx } from 'hono/jsx'
import { TestRunRecord, TestSuiteRecord } from '../db/schema'
import { AllowedEndpointRef, TestProfileView, TestScenarioInput } from '../types/testing'
import { IconList, IconPlay } from './icons'
import {
  PageShell,
  Card,
  CardBody,
  CardTable,
  CardEmptyState
} from './ui-kit'

export interface TestSuiteDetailPageProps {
  suite: TestSuiteRecord
  profile: TestProfileView | null
  specTitle: string
  scenarios: TestScenarioInput[]
  allowedEndpoints: AllowedEndpointRef[]
  runs: TestRunRecord[]
}

/**
 * Presenter page displaying a single Test Suite's configuration, MCP endpoint scope, or Manual scenarios/steps.
 */
export function TestSuiteDetailPage({
  suite,
  profile,
  specTitle,
  scenarios,
  allowedEndpoints,
  runs
}: TestSuiteDetailPageProps) {
  const isMcp = suite.mode === 'mcp'

  const headerActions = (
    <>
      <a
        href={profile ? `/tests/profiles/${profile.id}` : '/tests?tab=profiles'}
        class="btn btn-secondary btn-sm"
      >
        <span>← Back to Profile</span>
      </a>
      <a href={`/tests?tab=profiles&editSuite=${suite.id}`} class="btn btn-secondary btn-sm">
        <span>Edit Suite</span>
      </a>
      {!isMcp && (
        <form method="post" action={`/tests/suites/${suite.id}/run`} class="tests-inline-form">
          <button type="submit" class="btn btn-primary btn-sm">
            <IconPlay width={13} height={13} />
            <span>Run Suite</span>
          </button>
        </form>
      )}
    </>
  )

  return (
    <PageShell
      title={suite.name}
      icon={<IconPlay width={18} height={18} />}
      actions={headerActions}
    >
      {/* Suite Summary */}
      <Card title="Suite Overview">
        <CardBody>
          <div class="detail-kv-grid">
            <div class="detail-kv-item">
              <span class="form-label">Suite ID</span>
              <code class="font-mono font-xs text-main">{suite.id}</code>
            </div>
            <div class="detail-kv-item">
              <span class="form-label">Type</span>
              <span class={`role-badge-mono ${isMcp ? 'badge-mcp-type' : ''}`}>
                {isMcp ? 'MCP' : 'MANUAL'}
              </span>
            </div>
            <div class="detail-kv-item">
              <span class="form-label">Test Profile</span>
              {profile ? (
                <a href={`/tests/profiles/${profile.id}`} class="tests-id-link font-sm">
                  {profile.name}
                </a>
              ) : (
                <span class="font-sm text-muted">{suite.profileId}</span>
              )}
            </div>
            <div class="detail-kv-item">
              <span class="form-label">Specification</span>
              <span class="font-sm text-main">{specTitle}</span>
            </div>
            <div class="detail-kv-item">
              <span class="form-label">Created</span>
              <span class="font-mono font-xs text-muted">{new Date(suite.createdAt).toLocaleString()}</span>
            </div>
            <div class="detail-kv-item">
              <span class="form-label">Updated</span>
              <span class="font-mono font-xs text-muted">{new Date(suite.updatedAt).toLocaleString()}</span>
            </div>
          </div>
        </CardBody>
      </Card>

      {!isMcp && (
        <Card
          title="CI/CD Runner API"
          description="Trigger this suite headlessly from GitHub Actions or CI pipelines using a Personal MCP Token."
        >
          <CardBody>
            <div
              x-data={`{ copied: false, cmd: 'curl -f -X POST "<PORTAL_URL>/api/tests/suites/${suite.id}/run" -H "Authorization: Bearer $OPEN_API_PORTAL_TOKEN"' }`}
            >
              <pre class="report-pre" x-text="cmd"></pre>
              <div class="settings-form-actions">
                <button
                  type="button"
                  class="btn btn-secondary btn-xs"
                  x-on:click="navigator.clipboard.writeText(cmd); copied = true; setTimeout(() => copied = false, 2000)"
                  x-text="copied ? 'Copied!' : 'Copy curl command'"
                >
                  Copy curl command
                </button>
              </div>
            </div>
          </CardBody>
        </Card>
      )}

      {isMcp ? (
        <Card
          title="MCP Allowed Endpoints"
          description="Endpoints exposed to AI agents via get_suite_endpoints and run_test_scenarios."
        >
          {allowedEndpoints.length === 0 ? (
            <CardEmptyState message="All endpoints in the specification are allowed for this MCP suite." />
          ) : (
            <CardTable
              headers={[
                { label: 'Method' },
                { label: 'Path' }
              ]}
            >
              {allowedEndpoints.map((ep) => (
                <tr>
                  <td>
                    <span class={`method-badge ${ep.method.toLowerCase()}`}>{ep.method.toUpperCase()}</span>
                  </td>
                  <td>
                    <code class="font-mono font-xs text-main">{ep.path}</code>
                  </td>
                </tr>
              ))}
            </CardTable>
          )}
        </Card>
      ) : scenarios.length === 0 ? (
        <Card title="Scenarios">
          <CardEmptyState message="No scenarios defined in this suite yet." />
        </Card>
      ) : (
        <div class="report-scenarios-list">
          {scenarios.map((sc, sIdx) => (
            <Card key={sIdx} className="report-scenario-card">
              <div x-data="{ open: false }">
                <button
                  type="button"
                  class="report-scenario-header"
                  x-on:click="open = !open"
                >
                  <div class="report-scenario-title-group">
                    <span class="font-medium">#{sIdx + 1} {sc.name}</span>
                    {sc.description && (
                      <span class="text-muted font-sm">{sc.description}</span>
                    )}
                  </div>
                  <div class="report-scenario-meta">
                    <span class="text-muted font-xs">{(sc.steps || []).length} step(s)</span>
                    <span class="text-muted font-xs" x-text="open ? 'Hide' : 'Details'">Details</span>
                  </div>
                </button>

                <div x-show="open" x-cloak>
                  <CardTable
                    headers={[
                      { label: '#' },
                      { label: 'Step' },
                      { label: 'Method' },
                      { label: 'Path' },
                      { label: 'Expected Status' },
                      { label: 'Options' }
                    ]}
                  >
                    {(sc.steps || []).map((st, stIdx) => {
                      const expectedText = Array.isArray(st.expectedStatus)
                        ? st.expectedStatus.join(', ')
                        : String(st.expectedStatus)
                      const flags: string[] = []
                      if (st.skipAuth) flags.push('Skip Auth')
                      if (st.validateSchema !== false) flags.push('Validate Schema')
                      if (st.capture && Object.keys(st.capture).length > 0) {
                        flags.push(`Capture: ${Object.keys(st.capture).join(', ')}`)
                      }

                      return (
                        <tr>
                          <td class="font-mono font-xs text-muted">{stIdx + 1}</td>
                          <td class="font-sm text-main">{st.name || `${st.method.toUpperCase()} ${st.path}`}</td>
                          <td>
                            <span class={`method-badge ${st.method.toLowerCase()}`}>{st.method.toUpperCase()}</span>
                          </td>
                          <td>
                            <code class="font-mono font-xs text-main">{st.path}</code>
                          </td>
                          <td>
                            <code class="font-mono font-xs text-muted">{expectedText}</code>
                          </td>
                          <td class="font-xs text-muted">{flags.join(' · ') || 'Default'}</td>
                        </tr>
                      )
                    })}
                  </CardTable>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Suite Run History */}
      <Card title="Run History">
        {runs.length === 0 ? (
          <CardEmptyState message="No test runs recorded for this suite yet." />
        ) : (
          <CardTable
            headers={[
              { label: 'Run ID' },
              { label: 'Source' },
              { label: 'Result' },
              { label: 'Duration' },
              { label: 'Time' },
              { label: 'Report', alignRight: true }
            ]}
          >
            {runs.map((r) => (
              <tr>
                <td>
                  <a href={`/reports/${r.id}`} class="tests-id-link">
                    <code class="font-mono font-xs">{r.id}</code>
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
    </PageShell>
  )
}
