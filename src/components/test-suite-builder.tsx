import { jsx } from 'hono/jsx'
import { TestSuiteRecord } from '../db/schema'
import { TestProfileView } from '../types/testing'
import { IconCheck, IconPlus, IconTrash } from './icons'
import {
  Card,
  CardBody,
  FormRow,
  FormField,
  FormActions
} from './ui-kit'

export interface TestSuiteBuilderProps {
  profiles: TestProfileView[]
  editingSuite?: TestSuiteRecord | null
}

/**
 * Presenter component for creating and editing manual multi-step test suites.
 */
export function TestSuiteBuilder({
  profiles,
  editingSuite
}: TestSuiteBuilderProps) {
  return (
    <Card
      title={editingSuite ? `Edit Test Suite: ${editingSuite.name}` : 'Create Test Suite'}
      description="Choose Manual to build step-by-step scenarios, or MCP to configure an AI-accessible endpoint scope on a Test Profile."
      xShow="showSuiteForm"
      xCloak
    >
      <CardBody>
        <form
          method="post"
          action={editingSuite ? `/tests/suites/${editingSuite.id}` : '/tests/suites'}
          class="ui-form-stack"
          x-on:submit="prepareSuiteSubmit($event)"
        >
          <input type="hidden" name="scenariosJson" x-bind:value="serializedScenarios" />
          <input type="hidden" name="mode" x-bind:value="suiteMode" />

          <FormRow>
            <FormField label="Suite Name" htmlFor="suite-name">
              <input
                id="suite-name"
                name="name"
                type="text"
                class="input"
                required
                placeholder="e.g. Store Order Checkout Flow"
                x-model="suiteName"
              />
            </FormField>

            <FormField label="Target Profile" htmlFor="suite-profile">
              <select
                id="suite-profile"
                name="profileId"
                class="select"
                required
                x-model="suiteProfileId"
              >
                {profiles.length === 0 ? (
                  <option value="">No profiles available — create one in Test Profiles first</option>
                ) : (
                  profiles.map((p) => (
                    <option value={p.id}>
                      {p.name} ({p.authType === 'none' ? 'No Auth' : p.authType.toUpperCase()})
                    </option>
                  ))
                )}
              </select>
            </FormField>
          </FormRow>

          {/* Suite Mode Selector */}
          <div class="form-group">
            <label class="form-label">Suite Type</label>
            <div class="suite-mode-switcher">
              <button
                type="button"
                class="btn btn-sm"
                x-bind:class="suiteMode === 'manual' ? 'btn-primary' : 'btn-secondary'"
                x-on:click="suiteMode = 'manual'"
              >
                <span>Manual (Step Builder)</span>
              </button>
              <button
                type="button"
                class="btn btn-sm"
                x-bind:class="suiteMode === 'mcp' ? 'btn-primary' : 'btn-secondary'"
                x-on:click="suiteMode = 'mcp'"
              >
                <span>MCP (AI Agent Scope)</span>
              </button>
            </div>
          </div>

          {/* MCP Allowed Endpoints Scope */}
          <div class="tests-endpoints-picker" x-show="suiteMode === 'mcp'" x-cloak>
            <div class="tests-endpoints-picker-header">
              <label class="form-label">
                <span>
                  Allowed Endpoints <span class="share-spec-count">(leave unchecked to allow all)</span>
                </span>
              </label>
              <div class="tests-picker-actions">
                <button type="button" class="btn btn-secondary btn-xs" x-on:click="selectAllSuiteEndpoints()">
                  <span>Select All</span>
                </button>
                <button type="button" class="btn btn-secondary btn-xs" x-on:click="clearSuiteEndpoints()">
                  <span>Clear</span>
                </button>
              </div>
            </div>

            <div class="tests-endpoints-grid">
              <template x-for="ep in suiteProfileAllEndpoints" x-bind:key="ep.method + ' ' + ep.path">
                <label class="tests-endpoint-checkbox">
                  <input
                    type="checkbox"
                    name="allowedEndpoints"
                    class="table-checkbox"
                    x-bind:value="ep.method.toUpperCase() + ' ' + ep.path"
                    x-model="suiteAllowedEndpoints"
                  />
                  <span class="method-badge" x-bind:class="ep.method.toLowerCase()" x-text="ep.method.toUpperCase()"></span>
                  <code class="tests-endpoint-path" x-text="ep.path"></code>
                </label>
              </template>
            </div>
            <div class="form-label-hint">
              AI clients discover this suite via <code>list_test_profiles</code> → <code>list_mcp_suites</code> → <code>get_suite_endpoints</code> → <code>run_test_scenarios</code>.
            </div>
          </div>

          {/* Manual Scenarios & Steps Section */}
          <div x-show="suiteMode === 'manual'" class="ui-form-stack">
            {/* Scenarios Header & Mode Toggle */}
            <div class="suite-builder-toolbar">
              <div class="suite-builder-title-group">
                <span class="form-label">Scenarios</span>
                <span class="badge badge-subtle" x-text="suiteScenarios.length + ' scenario(s)'"></span>
              </div>
              <div class="tests-picker-actions">
                <button
                  type="button"
                  class="btn btn-secondary btn-xs"
                  x-on:click="toggleSuiteJsonMode()"
                  x-text="suiteJsonMode ? 'Visual Builder' : 'JSON Editor'"
                >
                  JSON Editor
                </button>
                <button
                  type="button"
                  class="btn btn-secondary btn-xs"
                  x-show="!suiteJsonMode"
                  x-on:click="addScenario()"
                >
                  <IconPlus width={11} height={11} />
                  <span>Add Scenario</span>
                </button>
              </div>
            </div>

            <div class="alert-error" x-show="suiteBuilderError" x-text="suiteBuilderError" x-cloak></div>

            {/* Raw JSON Mode */}
            <div x-show="suiteJsonMode" x-cloak class="suite-json-editor-wrap">
              <textarea
                class="input font-mono suite-json-textarea"
                rows={14}
                x-model="suiteJsonDraft"
                placeholder='[{"name": "Happy path", "steps": [{"method": "GET", "path": "/items", "expectedStatus": 200}]}]'
              ></textarea>
              <div class="form-label-hint">
                Edit raw scenario JSON directly. Switch back to Visual Builder or click Save to apply.
              </div>
            </div>

            {/* Visual Scenarios & Steps Builder */}
            <div x-show="!suiteJsonMode" class="suite-scenarios-list">
              <template x-for="(scenario, sIdx) in suiteScenarios" x-bind:key="sIdx">
                <div class="suite-scenario-card">
                  <div class="suite-scenario-header">
                    <div class="suite-scenario-fields">
                      <input
                        type="text"
                        class="input input-sm font-semibold"
                        placeholder="Scenario name (e.g. Create and fetch order)"
                        x-model="scenario.name"
                        x-bind:required="suiteMode === 'manual'"
                      />
                      <input
                        type="text"
                        class="input input-sm"
                        placeholder="Description (optional)"
                        x-model="scenario.description"
                      />
                    </div>
                    <div class="suite-scenario-actions">
                      <button
                        type="button"
                        class="btn btn-secondary btn-xs"
                        x-on:click="addStep(sIdx)"
                      >
                        <IconPlus width={11} height={11} />
                        <span>Add Step</span>
                      </button>
                      <button
                        type="button"
                        class="btn btn-danger btn-xs"
                        x-show="suiteScenarios.length > 1"
                        x-on:click="removeScenario(sIdx)"
                        title="Remove scenario"
                      >
                        <IconTrash width={11} height={11} />
                      </button>
                    </div>
                  </div>

                  {/* Steps inside Scenario */}
                  <div class="suite-steps-list">
                    <template x-for="(step, stIdx) in scenario.steps" x-bind:key="stIdx">
                      <div class="suite-step-card">
                        <div class="suite-step-top">
                          <span class="suite-step-index" x-text="'#' + (stIdx + 1)"></span>

                          <select
                            class="select suite-step-endpoint-select"
                            aria-label="Select Endpoint"
                            x-bind:value="step.method + ' ' + step.path"
                            x-on:change="applyEndpointToStep(sIdx, stIdx, $event.target.value)"
                          >
                            <option value="">Select endpoint...</option>
                            <template x-for="ep in suiteProfileAllEndpoints" x-bind:key="ep.method + ' ' + ep.path">
                              <option
                                x-bind:value="ep.method + ' ' + ep.path"
                                x-text="ep.method + ' ' + ep.path + (ep.summary ? ' — ' + ep.summary : '')"
                                x-bind:selected="(step.method + ' ' + step.path) === (ep.method + ' ' + ep.path)"
                              ></option>
                            </template>
                          </select>

                          <input
                            type="text"
                            class="input input-sm suite-step-name-input"
                            placeholder="Step label (optional)"
                            x-model="step.name"
                          />

                          <div class="suite-step-status-wrap" title="Expected HTTP status code(s), comma-separated">
                            <span class="font-xs text-muted">Expect</span>
                            <input
                              type="text"
                              class="input input-sm font-mono suite-step-status-input"
                              placeholder="200"
                              x-model="step.expectedStatusText"
                            />
                          </div>

                          <button
                            type="button"
                            class="btn btn-secondary btn-xs"
                            x-on:click="step._expanded = !step._expanded"
                            x-text="step._expanded ? 'Hide Details' : 'Details'"
                          >
                            Details
                          </button>

                          <button
                            type="button"
                            class="btn btn-danger btn-xs"
                            x-show="scenario.steps.length > 1"
                            x-on:click="removeStep(sIdx, stIdx)"
                            title="Remove step"
                          >
                            <IconTrash width={11} height={11} />
                          </button>
                        </div>

                        {/* Collapsible Step Details */}
                        <div class="suite-step-details" x-show="step._expanded" x-cloak>
                          <div class="suite-step-flags">
                            <label class="tests-checkbox-inline">
                              <input type="checkbox" class="table-checkbox" x-model="step.skipAuth" />
                              <span>Skip Auth (test 401/403)</span>
                            </label>
                            <label class="tests-checkbox-inline">
                              <input type="checkbox" class="table-checkbox" x-model="step.validateSchema" />
                              <span>Validate Response Schema</span>
                            </label>
                          </div>

                          <div class="suite-step-details-grid">
                            <div class="form-group">
                              <label class="form-label">Path Params <span class="form-label-hint">(JSON)</span></label>
                              <input
                                type="text"
                                class="input input-sm font-mono"
                                placeholder='{"id": "{{createdId}}"}'
                                x-model="step.pathParamsText"
                              />
                            </div>
                            <div class="form-group">
                              <label class="form-label">Query Params <span class="form-label-hint">(JSON)</span></label>
                              <input
                                type="text"
                                class="input input-sm font-mono"
                                placeholder='{"limit": "10"}'
                                x-model="step.queryParamsText"
                              />
                            </div>
                            <div class="form-group">
                              <label class="form-label">Headers <span class="form-label-hint">(JSON)</span></label>
                              <input
                                type="text"
                                class="input input-sm font-mono"
                                placeholder='{"X-Custom": "value"}'
                                x-model="step.headersText"
                              />
                            </div>
                            <div class="form-group">
                              <label class="form-label">Capture Variables <span class="form-label-hint">(JSON)</span></label>
                              <input
                                type="text"
                                class="input input-sm font-mono"
                                placeholder='{"createdId": "$.id"}'
                                x-model="step.captureText"
                              />
                            </div>
                          </div>

                          <div class="form-group">
                            <label class="form-label">Assertions <span class="form-label-hint">(JSON array, optional)</span></label>
                            <textarea
                              class="input font-mono suite-step-body-textarea"
                              rows={2}
                              placeholder='[{"path": "$.id", "op": "exists"}, {"source": "latency", "op": "lt", "value": 500}]'
                              x-model="step.assertionsText"
                            ></textarea>
                          </div>

                          <div class="form-group">
                            <label class="form-label">Request Body <span class="form-label-hint">(JSON or raw text)</span></label>
                            <textarea
                              class="input font-mono suite-step-body-textarea"
                              rows={3}
                              placeholder='{"productId": "prd_1", "quantity": 2}'
                              x-model="step.bodyText"
                            ></textarea>
                          </div>
                        </div>
                      </div>
                    </template>
                  </div>
                </div>
              </template>
            </div>
          </div>

          <FormActions>
            <button
              type="submit"
              class="btn btn-primary btn-sm"
              disabled={profiles.length === 0}
            >
              <IconCheck width={13} height={13} />
              <span>{editingSuite ? 'Update Suite' : 'Save Suite'}</span>
            </button>
            <a href="/tests?tab=profiles" class="btn btn-secondary btn-sm">
              <span>Cancel</span>
            </a>
          </FormActions>
        </form>
      </CardBody>
    </Card>
  )
}
