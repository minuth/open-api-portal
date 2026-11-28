import { jsx } from 'hono/jsx'
import { GitTokenRecord, McpTokenRecord, UserRecord } from '../db/schema'
import { SharedLinkWithCreator } from '../services/share-service'
import { SharedLinksTableContent } from '../routes/share'
import { McpTokenListContent } from '../routes/mcp-tokens'
import { IconSettings, IconPencil, IconTrash, IconPlus } from './icons'
import {
  PageShell,
  Card,
  CardBody,
  CardDrawer,
  CardTable,
  CardEmptyState,
  FormRow,
  FormField,
  FormActions
} from './ui-kit'

export interface SettingsPageProps {
  user?: UserRecord | null
  tokens?: GitTokenRecord[]
  users?: UserRecord[]
  sharedLinks?: SharedLinkWithCreator[]
  mcpTokens?: McpTokenRecord[]
  initialTab?: string
  allowPrivateProxyTargets?: boolean
}

export function SettingsPage({
  user,
  tokens = [],
  users = [],
  sharedLinks = [],
  mcpTokens = [],
  initialTab = 'account',
  allowPrivateProxyTargets = false
}: SettingsPageProps) {
  const isAdmin = user?.role === 'admin'
  const canConfigToken = user?.role === 'admin' || user?.role === 'editor'
  const canManageShare = user?.role === 'admin' || user?.role === 'editor'

  const alpineState = `{
    activeTab: '${initialTab}',
    showTokenForm: false,
    showInviteForm: false,
    tokenMode: 'add',
    tokenId: '',
    tokenName: '',
    tokenProvider: 'github',
    tokenSecret: '',
    resetTokenForm() {
      this.tokenMode = 'add';
      this.tokenId = '';
      this.tokenName = '';
      this.tokenProvider = 'github';
      this.tokenSecret = '';
      this.showTokenForm = false;
    },
    editToken(id, name, provider) {
      this.tokenMode = 'edit';
      this.tokenId = id;
      this.tokenName = name;
      this.tokenProvider = provider;
      this.tokenSecret = '';
      this.showTokenForm = true;
      this.$nextTick(() => {
        var el = document.getElementById('token-name-input');
        if (el) el.focus();
      });
    }
  }`

  return (
    <PageShell
      title="Settings"
      icon={<IconSettings width={18} height={18} />}
      xData={alpineState}
    >
      {/* Horizontal Tab Navigation */}
      <nav class="settings-tabs" aria-label="Settings Tabs">
        <button
          type="button"
          class="settings-tab-btn"
          x-bind:class="activeTab === 'account' ? 'active' : ''"
          x-on:click="activeTab = 'account'"
        >
          Account
        </button>

        <button
          type="button"
          class="settings-tab-btn"
          x-bind:class="activeTab === 'security' ? 'active' : ''"
          x-on:click="activeTab = 'security'"
        >
          Security
        </button>

        {canManageShare && (
          <button
            type="button"
            class="settings-tab-btn"
            x-bind:class="activeTab === 'shared-links' ? 'active' : ''"
            x-on:click="activeTab = 'shared-links'"
          >
            Shared Links
          </button>
        )}

        {canConfigToken && (
          <button
            type="button"
            class="settings-tab-btn"
            x-bind:class="activeTab === 'tokens' ? 'active' : ''"
            x-on:click="activeTab = 'tokens'"
          >
            Access Tokens
          </button>
        )}

        <button
          type="button"
          class="settings-tab-btn"
          x-bind:class="activeTab === 'mcp' ? 'active' : ''"
          x-on:click="activeTab = 'mcp'"
        >
          MCP Tokens
        </button>

        {isAdmin && (
          <button
            type="button"
            class="settings-tab-btn"
            x-bind:class="activeTab === 'users' ? 'active' : ''"
            x-on:click="activeTab = 'users'"
          >
            Team Members
          </button>
        )}
      </nav>

      {/* ─── TAB 1: Account ─── */}
      <div x-show="activeTab === 'account'" class="settings-section">
        <Card title="Profile" description="Your active user identity and access role.">
          <CardBody>
            <div class="settings-prop-list">
              <div class="settings-prop-row">
                <span class="settings-prop-label">Username</span>
                <span class="settings-prop-val font-mono">{user?.username || '—'}</span>
              </div>
              <div class="settings-prop-row">
                <span class="settings-prop-label">Email Address</span>
                <span class="settings-prop-val">{user?.email || '—'}</span>
              </div>
              <div class="settings-prop-row">
                <span class="settings-prop-label">Role</span>
                <span class="role-badge-mono">{(user?.role || 'viewer').toUpperCase()}</span>
              </div>
              <div class="settings-prop-row">
                <span class="settings-prop-label">User ID</span>
                <span class="settings-prop-val font-mono text-muted font-sm">{user?.id || '—'}</span>
              </div>
            </div>
          </CardBody>
        </Card>
      </div>

      {/* ─── TAB 2: Security ─── */}
      <div x-show="activeTab === 'security'" x-cloak class="settings-section">
        <Card title="Change Password" description="Update your sign-in password. Minimum 6 characters.">
          <CardBody>
            <form
              hx-post="/api/auth/change-password"
              hx-target="#password-feedback"
              hx-swap="innerHTML"
              hx-indicator="#password-submit-btn"
              hx-disabled-elt="#password-submit-btn"
              class="ui-form-stack"
              {...{
                'hx-on::before-request': 'var fb = document.getElementById("password-feedback"); if (fb) fb.innerHTML = "";',
                'hx-on::before-swap': 'if (event.detail.xhr && event.detail.xhr.status >= 400) { event.detail.shouldSwap = true; event.detail.isError = false; }',
                'hx-on::after-request': 'if (event.detail.xhr && event.detail.xhr.status === 200) { this.reset(); }'
              }}
            >
              <div id="password-feedback"></div>

              <FormField label="Current Password" htmlFor="current-pwd">
                <input
                  id="current-pwd"
                  type="password"
                  name="currentPassword"
                  required
                  autocomplete="current-password"
                  placeholder="Enter current password"
                  class="input"
                />
              </FormField>

              <FormField label="New Password" htmlFor="new-pwd">
                <input
                  id="new-pwd"
                  type="password"
                  name="newPassword"
                  required
                  minLength={6}
                  autocomplete="new-password"
                  placeholder="Enter new password"
                  class="input"
                />
              </FormField>

              <FormField label="Confirm New Password" htmlFor="confirm-pwd">
                <input
                  id="confirm-pwd"
                  type="password"
                  name="confirmPassword"
                  required
                  minLength={6}
                  autocomplete="new-password"
                  placeholder="Confirm new password"
                  class="input"
                />
              </FormField>

              <FormActions>
                <button type="submit" id="password-submit-btn" class="btn btn-primary btn-sm">
                  <span class="htmx-indicator btn-spinner" aria-hidden="true"></span>
                  <span class="btn-label-idle">Update Password</span>
                  <span class="htmx-indicator btn-label-loading">Updating…</span>
                </button>
              </FormActions>
            </form>
          </CardBody>
        </Card>

        {isAdmin && (
          <Card
            title="Proxy &amp; SSRF Policy"
            description="Control whether the server-side proxy and URL importer can reach localhost or private network addresses."
          >
            <CardBody>
              <form
                hx-post="/api/settings/proxy-policy"
                hx-target="#proxy-policy-feedback"
                hx-swap="innerHTML"
                hx-indicator="#proxy-policy-submit-btn"
                hx-disabled-elt="#proxy-policy-submit-btn"
                class="ui-form-stack"
                {...{
                  'hx-on::before-request': 'var fb = document.getElementById("proxy-policy-feedback"); if (fb) fb.innerHTML = "";'
                }}
              >
                <div id="proxy-policy-feedback"></div>

                <div class="settings-warning-box" role="note">
                  <strong>Security Warning:</strong> Disabled by default to prevent Server-Side Request Forgery (SSRF).
                  Only enable this if you are running Open API Portal locally to test <code>localhost</code> APIs or the companion Mock Server.
                  Keep this disabled on shared or public deployments.
                </div>

                <label class="radio-option-item">
                  <input
                    type="checkbox"
                    name="allowPrivateProxyTargets"
                    value="true"
                    checked={allowPrivateProxyTargets}
                    class="table-checkbox"
                  />
                  <div>
                    <div class="radio-option-heading">Allow Localhost &amp; Private Network Targets</div>
                    <div class="radio-option-sub">
                      Permits <code>/api/proxy</code> and <code>/api/upload-url</code> to connect to <code>localhost</code>, <code>127.0.0.1</code>, and private LAN IP ranges.
                    </div>
                  </div>
                </label>

                <FormActions>
                  <button type="submit" id="proxy-policy-submit-btn" class="btn btn-primary btn-sm">
                    <span class="htmx-indicator btn-spinner" aria-hidden="true"></span>
                    <span class="btn-label-idle">Save Policy</span>
                    <span class="htmx-indicator btn-label-loading">Saving…</span>
                  </button>
                </FormActions>
              </form>
            </CardBody>
          </Card>
        )}
      </div>

      {/* ─── TAB 3: Shared Links (Admin & Editor) ─── */}
      {canManageShare && (
        <div x-show="activeTab === 'shared-links'" x-cloak class="settings-section">
          <Card
            title="Public Shared Links"
            actions={
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                x-on:click="$dispatch('open-share-modal')"
              >
                <IconPlus width={13} height={13} />
                <span>Create Share Link</span>
              </button>
            }
          >
            <div id="shared-links-tab-content">
              <SharedLinksTableContent links={sharedLinks} />
            </div>
          </Card>
        </div>
      )}

      {/* ─── TAB 4: Access Tokens (Admin & Editor) ─── */}
      {canConfigToken && (
        <div x-show="activeTab === 'tokens'" x-cloak class="settings-section">
          <Card
            title="Personal Access Tokens"
            description="Encrypted with AES-256-GCM. Used to synchronize private GitHub and GitLab repositories."
            actions={
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                x-on:click="showTokenForm = !showTokenForm; if (!showTokenForm) resetTokenForm();"
              >
                <IconPlus width={13} height={13} />
                <span x-text="showTokenForm ? 'Close Form' : 'Add Token'">Add Token</span>
              </button>
            }
          >
            <CardDrawer xShow="showTokenForm">
              <form
                hx-post="/api/scm/tokens"
                hx-target="#token-feedback"
                hx-swap="innerHTML"
                class="ui-form-stack"
                autocomplete="off"
                {...{
                  'hx-on::before-request': 'var fb = document.getElementById("token-feedback"); if (fb) fb.innerHTML = "";',
                  'hx-on::before-swap': 'if (event.detail.xhr && event.detail.xhr.status >= 400) { event.detail.shouldSwap = true; event.detail.isError = false; }',
                  'hx-on::after-request': 'if (event.detail.xhr && event.detail.xhr.status === 200) { resetTokenForm(); window.location.reload(); }'
                }}
              >
                <div id="token-feedback"></div>
                <input type="hidden" name="tokenId" x-model="tokenId" />

                <FormField label="Provider">
                  <div class="radio-group-inline">
                    <label class="radio-label-inline">
                      <input type="radio" name="provider" value="github" x-model="tokenProvider" />
                      <span>GitHub</span>
                    </label>
                    <label class="radio-label-inline">
                      <input type="radio" name="provider" value="gitlab" x-model="tokenProvider" />
                      <span>GitLab</span>
                    </label>
                  </div>
                </FormField>

                <FormField label="Label Name" htmlFor="token-name-input">
                  <input
                    id="token-name-input"
                    type="text"
                    name="name"
                    x-model="tokenName"
                    required
                    autocomplete="off"
                    placeholder="e.g. Org Read-Only Token"
                    class="input"
                  />
                </FormField>

                <FormField
                  label="Token Secret"
                  htmlFor="token-secret-input"
                  hint={<span x-show="tokenMode === 'edit'">(leave empty to keep current)</span>}
                >
                  <input
                    id="token-secret-input"
                    type="password"
                    name="rawToken"
                    x-model="tokenSecret"
                    x-bind:required="tokenMode === 'add'"
                    autocomplete="new-password"
                    placeholder="ghp_... or glpat-..."
                    class="input font-mono"
                  />
                </FormField>

                <FormActions>
                  <button type="submit" class="btn btn-primary btn-sm">
                    <span x-text="tokenMode === 'add' ? 'Save Token' : 'Update Token'">Save Token</span>
                  </button>
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    x-on:click="resetTokenForm()"
                  >
                    <span>Cancel</span>
                  </button>
                </FormActions>
              </form>
            </CardDrawer>

            {tokens.length === 0 ? (
              <CardEmptyState
                message="No personal access tokens configured yet."
                xShow="!showTokenForm"
              />
            ) : (
              <CardTable
                headers={[
                  { label: 'Label Name' },
                  { label: 'Provider' },
                  { label: 'Status' },
                  { label: 'Created' },
                  { label: 'Actions', alignRight: true }
                ]}
              >
                {tokens.map((t) => (
                  <tr key={t.id}>
                    <td class="font-semibold text-main">{t.name}</td>
                    <td>
                      <span class="role-badge-mono">
                        {t.provider === 'github' ? 'GitHub' : 'GitLab'}
                      </span>
                    </td>
                    <td class="font-mono text-muted font-sm">AES-256</td>
                    <td class="font-mono text-muted font-sm">
                      {new Date(t.createdAt).toLocaleDateString()}
                    </td>
                    <td>
                      <div class="token-row-actions">
                        <button
                          type="button"
                          class="btn btn-secondary btn-sm"
                          title="Edit Token"
                          x-on:click={`editToken('${t.id}', '${t.name.replace(/'/g, "\\'")}', '${t.provider}')`}
                        >
                          <IconPencil width={12} height={12} />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          class="btn btn-secondary btn-sm"
                          title="Delete Token"
                          hx-delete={`/api/scm/tokens/${t.id}`}
                          hx-confirm={`Delete token "${t.name}"?`}
                          hx-target="closest tr"
                          hx-swap="outerHTML"
                        >
                          <IconTrash width={12} height={12} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </CardTable>
            )}
          </Card>
        </div>
      )}

      {/* ─── TAB 5: Personal MCP Tokens ─── */}
      <div x-show="activeTab === 'mcp'" x-cloak class="settings-section">
        <Card
          title="Personal MCP Access Tokens"
          description="Authenticate Antigravity or other IDE MCP clients against your configured test profiles."
          actions={
            <a href="/tests" class="btn btn-secondary btn-sm">
              <span>Configure Test Profiles</span>
            </a>
          }
        >
          <CardDrawer>
            <form
              hx-post="/api/mcp-tokens"
              hx-target="#mcp-tokens-list-container"
              hx-swap="outerHTML"
              class="mcp-token-create-form"
              autocomplete="off"
            >
              <FormField label="Token Label" htmlFor="mcp-token-name-input">
                <div class="mcp-token-create-row">
                  <input
                    id="mcp-token-name-input"
                    type="text"
                    name="name"
                    class="input"
                    placeholder="Token label (e.g. Cursor Local, Antigravity)"
                    required
                  />
                  <button type="submit" class="btn btn-primary btn-sm">
                    <IconPlus width={13} height={13} />
                    <span>Generate MCP Token</span>
                  </button>
                </div>
              </FormField>
            </form>
          </CardDrawer>

          <McpTokenListContent tokens={mcpTokens} />
        </Card>
      </div>

      {/* ─── TAB 6: Team Members (Admin Only) ─── */}
      {isAdmin && (
        <div x-show="activeTab === 'users'" x-cloak class="settings-section">
          <Card
            title="Team Members"
            description="Active portal user accounts and assigned roles."
            actions={
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                x-on:click="showInviteForm = !showInviteForm"
              >
                <IconPlus width={13} height={13} />
                <span x-text="showInviteForm ? 'Close Form' : 'Invite User'">Invite User</span>
              </button>
            }
          >
            <CardDrawer xShow="showInviteForm">
              <form
                hx-post="/api/users/invite"
                hx-target="#invite-feedback"
                hx-swap="innerHTML"
                class="ui-form-stack"
                autocomplete="off"
                {...{
                  'hx-on::before-request': 'var fb = document.getElementById("invite-feedback"); if (fb) fb.innerHTML = "";',
                  'hx-on::before-swap': 'if (event.detail.xhr && event.detail.xhr.status >= 400) { event.detail.shouldSwap = true; event.detail.isError = false; }',
                  'hx-on::after-request': 'if (event.detail.xhr && event.detail.xhr.status === 200) { this.reset(); setTimeout(() => window.location.reload(), 1400); }'
                }}
              >
                <div id="invite-feedback"></div>

                <FormRow>
                  <FormField label="Username" htmlFor="new-username">
                    <input
                      id="new-username"
                      type="text"
                      name="username"
                      required
                      autocomplete="off"
                      placeholder="john.doe"
                      class="input"
                    />
                  </FormField>

                  <FormField label="Role" htmlFor="new-role">
                    <select id="new-role" name="role" class="select">
                      <option value="viewer">Viewer (Read &amp; Sandbox)</option>
                      <option value="editor">Editor (Upload &amp; SCM)</option>
                      <option value="admin">Admin (Full Control)</option>
                    </select>
                  </FormField>
                </FormRow>

                <FormField label="Email Address" htmlFor="new-email">
                  <input
                    id="new-email"
                    type="email"
                    name="email"
                    required
                    autocomplete="off"
                    placeholder="john.doe@company.com"
                    class="input"
                  />
                </FormField>

                <FormField label="Initial Password" htmlFor="new-user-pwd">
                  <input
                    id="new-user-pwd"
                    type="password"
                    name="password"
                    required
                    minLength={6}
                    autocomplete="new-password"
                    placeholder="Minimum 6 characters"
                    class="input"
                  />
                </FormField>

                <FormActions>
                  <button type="submit" class="btn btn-primary btn-sm">
                    <span>Create User</span>
                  </button>
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    x-on:click="showInviteForm = false"
                  >
                    <span>Cancel</span>
                  </button>
                </FormActions>
              </form>
            </CardDrawer>

            <CardTable
              headers={[
                { label: 'Username' },
                { label: 'Email' },
                { label: 'Role' },
                { label: 'Created' }
              ]}
            >
              {users.map((u) => (
                <tr key={u.id}>
                  <td class="font-mono font-semibold text-main">{u.username}</td>
                  <td class="text-muted">{u.email}</td>
                  <td>
                    <span class="role-badge-mono">{u.role.toUpperCase()}</span>
                  </td>
                  <td class="font-mono text-muted font-sm">
                    {new Date(u.createdAt).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </CardTable>
          </Card>
        </div>
      )}
    </PageShell>
  )
}
