import { jsx } from 'hono/jsx'
import { TestRunRecord, TestSuiteRecord } from '../db/schema'
import { ScenarioExecutionResult, TestProfileView } from '../types/testing'
import { IconCheck, IconPlay, IconList } from './icons'
import { PageShell, Card, CardTable } from './ui-kit'

export interface TestReportPageProps {
  run: TestRunRecord
  profile: TestProfileView | null
  suite?: TestSuiteRecord | null
  results: ScenarioExecutionResult[]
  savedSuccess?: boolean
}

export function TestReportPage({ run, profile, suite, results, savedSuccess }: TestReportPageProps) {
  const allPassed = run.failedCount === 0

  const subtitleMeta = (
    <div class="report-meta-row">
      {suite && (
        <span>
          Suite:{' '}
          <a href={`/tests/suites/${suite.id}`} class="tests-title-link">
            <strong>{suite.name}</strong>
          </a>
        </span>
      )}
      <span>
        Profile:{' '}
        {profile ? (
          <a href={`/tests/profiles/${profile.id}`} class="tests-title-link">
            <strong>{profile.name}</strong>
          </a>
        ) : (
          <strong>{run.profileId}</strong>
        )}
      </span>
      <span>Source: <strong>{run.triggeredBy.toUpperCase()}</strong></span>
      <span>Duration: <strong>{run.durationMs}ms</strong></span>
      <span>Executed: <strong>{new Date(run.createdAt).toLocaleString()}</strong></span>
    </div>
  )

  const headerActions = (
    <>
      <form method="post" action={`/reports/${run.id}/rerun`} class="tests-inline-form">
        <button type="submit" class="btn btn-secondary btn-sm">
          <IconPlay width={13} height={13} />
          <span>Re-run</span>
        </button>
      </form>

      <form method="post" action={`/reports/${run.id}/save-suite`} class="report-save-suite-form">
        <input
          type="text"
          name="name"
          class="input input-sm"
          placeholder="Suite name..."
          required
        />
        <button type="submit" class="btn btn-primary btn-sm">
          <IconCheck width={13} height={13} />
          <span>Save as Suite</span>
        </button>
      </form>
    </>
  )

  const summaryBadge = (
    <span class={allPassed ? 'status-pass-pill' : 'status-fail-pill'}>
      {run.passedCount} Passed &bull; {run.failedCount} Failed
    </span>
  )

  const breadcrumbLink = suite ? (
    <a href={`/tests/suites/${suite.id}`} class="text-muted font-sm">&larr; Back to Suite: {suite.name}</a>
  ) : profile ? (
    <a href={`/tests/profiles/${profile.id}`} class="text-muted font-sm">&larr; Back to Profile: {profile.name}</a>
  ) : (
    <a href="/tests" class="text-muted font-sm">&larr; Back to Test Profiles</a>
  )

  return (
    <PageShell
      title={`Test Run Report: ${run.id}`}
      icon={<IconList width={18} height={18} />}
      badge={summaryBadge}
      breadcrumb={breadcrumbLink}
      subtitle={subtitleMeta}
      actions={headerActions}
    >
      {savedSuccess && (
        <div class="alert-success tests-alert">
          <span>Saved as reusable test suite! You can re-run it anytime from the Test Profiles page.</span>
        </div>
      )}

      <div class="report-scenarios-list">
        {results.map((scenario, sIdx) => (
          <Card
            className={`report-scenario-card ${scenario.passed ? 'report-pass-border' : 'report-fail-border'}`}
          >
            <div x-data={`{ open: ${scenario.passed ? 'false' : 'true'} }`}>
              <button
                type="button"
                class="report-scenario-header"
                x-on:click="open = !open"
              >
                <div class="report-scenario-title-group">
                  <span class={scenario.passed ? 'status-pass-pill' : 'status-fail-pill'}>
                    {scenario.passed ? 'PASS' : 'FAIL'}
                  </span>
                  <span class="font-medium">#{sIdx + 1} {scenario.name}</span>
                  {scenario.description && (
                    <span class="text-muted font-sm">{scenario.description}</span>
                  )}
                </div>
                <div class="report-scenario-meta">
                  <span class="text-muted font-xs">{scenario.steps.length} step(s)</span>
                  <span class="text-muted font-xs">{scenario.durationMs}ms</span>
                  <span class="text-muted font-xs" x-text="open ? 'Hide' : 'Details'">Details</span>
                </div>
              </button>

              <div class="report-steps-list" x-show="open" x-cloak>
                {scenario.steps.map((step) => (
                  <div class="report-step-item">
                    <div class="report-step-summary">
                      <div class="report-step-left">
                        <span class={step.passed ? 'status-pass-pill' : 'status-fail-pill'}>
                          {step.passed ? 'PASS' : 'FAIL'}
                        </span>
                        <span class={`method-badge ${step.method.toLowerCase()}`}>
                          {step.method}
                        </span>
                        <code class="font-sm">{step.resolvedPath}</code>
                      </div>
                      <div class="report-step-right">
                        <span class="font-xs text-muted">
                          Expected: {step.expectedStatus.join(' | ')}
                        </span>
                        <span class={`font-xs font-medium ${step.passed ? 'text-pass' : 'text-fail'}`}>
                          Actual: {step.actualStatus || 'ERR'}
                        </span>
                        <span class="font-xs text-muted">{step.latencyMs}ms</span>
                      </div>
                    </div>

                    {step.error && (
                      <div class="alert-error report-step-error">
                        <code>{step.error}</code>
                      </div>
                    )}

                    {step.schemaViolations.length > 0 && (
                      <div class="report-schema-diff">
                        <div class="report-subsection-title">Schema Violations</div>
                        <CardTable
                          wrapperClassName="report-schema-table"
                          headers={[
                            { label: 'JSONPath' },
                            { label: 'Expected' },
                            { label: 'Actual' }
                          ]}
                        >
                          {step.schemaViolations.map((v) => (
                            <tr>
                              <td><code>{v.path}</code></td>
                              <td>{v.expected}</td>
                              <td><code>{v.actual}</code></td>
                            </tr>
                          ))}
                        </CardTable>
                      </div>
                    )}

                    {(step.assertionFailures || []).length > 0 && (
                      <div class="report-schema-diff">
                        <div class="report-subsection-title">Assertion Failures</div>
                        <CardTable
                          wrapperClassName="report-schema-table"
                          headers={[
                            { label: 'Target' },
                            { label: 'Expected' },
                            { label: 'Actual' }
                          ]}
                        >
                          {(step.assertionFailures || []).map((f) => (
                            <tr>
                              <td><code>{f.path}</code></td>
                              <td>{f.expected}</td>
                              <td><code>{f.actual}</code></td>
                            </tr>
                          ))}
                        </CardTable>
                      </div>
                    )}

                    <div class="report-io-grid">
                      <div class="report-io-col">
                        <div class="report-subsection-title">Request (Secrets Redacted)</div>
                        <pre class="report-pre">{JSON.stringify(
                          {
                            headers: step.requestHeaders,
                            body: step.requestBody ? tryParseJson(step.requestBody) : undefined
                          },
                          null,
                          2
                        )}</pre>
                      </div>
                      <div class="report-io-col">
                        <div class="report-subsection-title">Response (Secrets Redacted)</div>
                        <pre class="report-pre">{JSON.stringify(
                          {
                            status: step.actualStatus,
                            headers: step.responseHeaders,
                            body: step.responseBody ? tryParseJson(step.responseBody) : undefined
                          },
                          null,
                          2
                        )}</pre>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </PageShell>
  )
}

function tryParseJson(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}
