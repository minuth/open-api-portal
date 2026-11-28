import { jsx } from 'hono/jsx'
import { TestRunRecord, TestSuiteRecord } from '../db/schema'
import { TestProfileView } from '../types/testing'
import { IconList, IconPlay, IconPlus, IconTrash } from './icons'
import {
  PageShell,
  Card,
  CardBody,
  CardTable,
  CardEmptyState
} from './ui-kit'

export interface EndpointCoverageSummary {
  totalEndpoints: number
  coveredEndpoints: number
  uncoveredEndpoints: Array<{ method: string; path: string; summary: string }>
}

export interface TestProfileDetailPageProps {
  profile: TestProfileView
  specTitle: string
  suites: TestSuiteRecord[]
  recentRuns: TestRunRecord[]
  coverage?: EndpointCoverageSummary
}

/**
 * Presenter page displaying a single Test Profile's configuration, suites, and recent runs.
 */
export function TestProfileDetailPage({
  profile,
  specTitle,
  suites,
  recentRuns,
  coverage
}: TestProfileDetailPageProps) {
  const suiteNameMap = new Map(suites.map((s) => [s.id, s.name]))
  const headerActions = (
    <>
      <a href="/tests?tab=profiles" class="btn btn-secondary btn-sm">
        <span>← Back to Profiles</span>
      </a>
      <a href={`/tests?tab=profiles&edit=${profile.id}`} class="btn btn-secondary btn-sm">
        <span>Edit Profile</span>
      </a>
      <a href={`/tests?tab=profiles&newSuite=1&profileId=${profile.id}`} class="btn btn-primary btn-sm">
        <IconPlus width={13} height={13} />
        <span>Add Suite</span>
      </a>
    </>
  )

  return (
    <PageShell
      title={profile.name}
      icon={<IconPlay width={18} height={18} />}
      actions={headerActions}
    >
      {/* Profile Configuration Summary */}
      <Card title="Profile Configuration">
        <CardBody>
          <div class="detail-kv-grid">
            <div class="detail-kv-item">
              <span class="form-label">Profile ID</span>
              <code class="font-mono font-xs text-main">{profile.id}</code>
            </div>
            <div class="detail-kv-item">
              <span class="form-label">OpenAPI Specification</span>
              <span class="font-sm text-main">{specTitle}</span>
            </div>
            <div class="detail-kv-item">
              <span class="form-label">Target Base URL</span>
              <code class="font-mono font-xs text-main">{profile.baseUrl}</code>
            </div>
            <div class="detail-kv-item">
              <span class="form-label">Authentication</span>
              <span class="role-badge-mono">{profile.authType.toUpperCase()}</span>
            </div>
            <div class="detail-kv-item">
              <span class="form-label">Created</span>
              <span class="font-mono font-xs text-muted">{new Date(profile.createdAt).toLocaleString()}</span>
            </div>
            <div class="detail-kv-item">
              <span class="form-label">Updated</span>
              <span class="font-mono font-xs text-muted">{new Date(profile.updatedAt).toLocaleString()}</span>
            </div>
          </div>
        </CardBody>
      </Card>

      {/* Endpoint Coverage */}
      {coverage && (
        <Card
          title="Endpoint Coverage"
          description={`${coverage.coveredEndpoints} of ${coverage.totalEndpoints} endpoints covered (${coverage.totalEndpoints > 0 ? Math.round((coverage.coveredEndpoints / coverage.totalEndpoints) * 100) : 0}%) across saved suites and recent runs.`}
        >
          {coverage.uncoveredEndpoints.length === 0 ? (
            <CardEmptyState message="All endpoints in this specification are covered." />
          ) : (
            <CardTable
              headers={[
                { label: 'Method' },
                { label: 'Uncovered Path' },
                { label: 'Summary' }
              ]}
            >
              {coverage.uncoveredEndpoints.map((ep) => (
                <tr>
                  <td>
                    <span class={`method-badge ${ep.method.toLowerCase()}`}>{ep.method.toUpperCase()}</span>
                  </td>
                  <td>
                    <code class="font-mono font-xs text-main">{ep.path}</code>
                  </td>
                  <td class="text-muted font-xs">{ep.summary || '—'}</td>
                </tr>
              ))}
            </CardTable>
          )}
        </Card>
      )}

      {/* Suites under this Profile */}
      <Card title="Test Suites">
        {suites.length === 0 ? (
          <CardEmptyState message='No test suites under this profile yet. Click "Add Suite" above to create one.' />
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
            {suites.map((s) => {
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

      {/* Recent Runs for this Profile */}
      <Card title="Recent Test Runs">
        {recentRuns.length === 0 ? (
          <CardEmptyState message="No test runs recorded for this profile yet." />
        ) : (
          <CardTable
            headers={[
              { label: 'Run ID' },
              { label: 'Suite' },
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
