import { jsx } from 'hono/jsx'
import { MethodBadge } from './method-badge'
import { EndpointOperation, OpenApiDocument, SpecSummary, TagObject } from '../types/openapi'
import { IconLock, IconSearch } from './icons'
import { resolveEndpointSecurity } from '../utils/auth-metadata'

export interface SpecSidebarProps {
  specs: SpecSummary[]
  activeSpecId?: string
  endpoints: EndpointOperation[]
  tags?: TagObject[]
  activeEndpointId?: string
  spec?: OpenApiDocument
  shareToken?: string
}

export const SpecSidebar = ({
  specs,
  activeSpecId,
  endpoints,
  tags = [],
  activeEndpointId,
  spec,
  shareToken
}: SpecSidebarProps) => {
  // Group endpoints by tag
  const tagGroups = new Map<string, EndpointOperation[]>()

  for (const tag of tags) {
    tagGroups.set(tag.name, [])
  }

  const UNTAGGED = 'Default'

  for (const ep of endpoints) {
    if (ep.tags && ep.tags.length > 0) {
      for (const tag of ep.tags) {
        if (!tagGroups.has(tag)) {
          tagGroups.set(tag, [])
        }
        tagGroups.get(tag)?.push(ep)
      }
    } else {
      if (!tagGroups.has(UNTAGGED)) {
        tagGroups.set(UNTAGGED, [])
      }
      tagGroups.get(UNTAGGED)?.push(ep)
    }
  }

  for (const [key, list] of tagGroups.entries()) {
    if (list.length === 0) {
      tagGroups.delete(key)
    }
  }

  // Initial active ID for Alpine (server-rendered)
  const initialActiveId = activeEndpointId || ''
  const specServers = (spec?.servers && spec.servers.length > 0)
    ? spec.servers.map((s) => ({ url: s.url, description: s.description || '' }))
    : [{ url: 'http://localhost:3000', description: 'Default' }]

  return (
    <aside
      class="sidebar"
      data-spec-id={activeSpecId || ''}
      data-spec-servers={JSON.stringify(specServers)}
      x-data={`{
        search: '',
        activeId: '${initialActiveId}',
        specId: '',
        specServers: [],
        customServers: [],
        selectedServer: '',
        addingServer: false,
        newServerName: '',
        newServerUrl: '',
        serverError: '',
        get allServers() {
          const seen = new Set();
          const list = [];
          for (const s of [...this.specServers, ...this.customServers]) {
            if (s && s.url && !seen.has(s.url)) {
              seen.add(s.url);
              list.push(s);
            }
          }
          return list;
        },
        get isSelectedCustom() {
          return this.customServers.some((s) => s.url === this.selectedServer) &&
            !this.specServers.some((s) => s.url === this.selectedServer);
        },
        loadServers() {
          this.specId = this.$el.dataset.specId || '${activeSpecId || ''}';
          try {
            this.specServers = JSON.parse(this.$el.dataset.specServers || '[]');
          } catch {
            this.specServers = [];
          }
          try {
            const rawServers = this.specId ? localStorage.getItem('portal_servers_' + this.specId) : null;
            const parsed = rawServers ? JSON.parse(rawServers) : [];
            this.customServers = Array.isArray(parsed) ? parsed : [];
          } catch {
            this.customServers = [];
          }
          let saved = '';
          try {
            saved = this.specId ? (localStorage.getItem('portal_selected_server_' + this.specId) || '') : '';
          } catch {}
          const match = saved && this.allServers.some((s) => s.url === saved);
          this.selectedServer = match ? saved : (this.allServers[0]?.url || 'http://localhost:3000');
          this.$nextTick(() => {
            if (this.$refs.serverSelect) {
              this.$refs.serverSelect.value = this.selectedServer;
            }
          });
        },
        persistCustomServers() {
          if (!this.specId) return;
          try {
            localStorage.setItem('portal_servers_' + this.specId, JSON.stringify(this.customServers || []));
          } catch {}
          if (window.saveSpecCustomServers) {
            window.saveSpecCustomServers(this.specId, this.customServers);
          }
        },
        onServerChange() {
          if (this.specId) {
            try {
              localStorage.setItem('portal_selected_server_' + this.specId, this.selectedServer || '');
            } catch {}
          }
          if (window.setSpecSelectedServer) {
            window.setSpecSelectedServer(this.specId, this.selectedServer);
          }
          window.dispatchEvent(new CustomEvent('spec-server-updated', {
            detail: {
              specId: this.specId,
              selectedUrl: this.selectedServer,
              customServers: this.customServers
            }
          }));
        },
        toggleAddServer() {
          this.addingServer = !this.addingServer;
          this.serverError = '';
          if (this.addingServer) {
            this.newServerName = '';
            this.newServerUrl = '';
            this.$nextTick(() => {
              if (this.$refs.newServerInput) this.$refs.newServerInput.focus();
            });
          }
        },
        addCustomServer() {
          let raw = (this.newServerUrl || '').trim();
          const name = (this.newServerName || '').trim();
          if (!raw) {
            this.serverError = 'Enter a server URL.';
            return;
          }
          if (!/^https?:\\/\\//i.test(raw)) {
            raw = (/^(localhost|127\\.0\\.0\\.1|\\[::1\\])(:|\\/|$)/i.test(raw) ? 'http://' : 'https://') + raw;
          }
          raw = raw.replace(/\\/+$/, '');
          try {
            new URL(raw);
          } catch {
            this.serverError = 'Invalid URL format.';
            return;
          }
          if (!this.allServers.some((s) => s.url === raw)) {
            this.customServers = [...this.customServers, { url: raw, description: name || 'Custom' }];
            this.persistCustomServers();
          }
          this.selectedServer = raw;
          this.newServerName = '';
          this.newServerUrl = '';
          this.serverError = '';
          this.addingServer = false;
          this.$nextTick(() => {
            if (this.$refs.serverSelect) {
              this.$refs.serverSelect.value = this.selectedServer;
            }
          });
          this.onServerChange();
        },
        removeCustomServer() {
          if (!this.isSelectedCustom) return;
          this.customServers = this.customServers.filter((s) => s.url !== this.selectedServer);
          this.persistCustomServers();
          this.selectedServer = this.allServers[0]?.url || 'http://localhost:3000';
          this.onServerChange();
        },
        init() {
          this.search = '';
          this.loadServers();
          const searchInput = this.$el.querySelector('#sidebar-endpoint-search');
          if (searchInput) {
            searchInput.value = '';
          }
          const syncFromHash = () => {
            const raw = window.location.hash ? window.location.hash.slice(1) : ''
            if (!raw) return
            const target = decodeURIComponent(raw).toLowerCase()
            const btn = document.querySelector('[data-endpoint-id=\"' + target + '\"]') ||
                        Array.from(document.querySelectorAll('.sidebar-endpoint-item')).find(b => {
                          const eid = (b.getAttribute('data-endpoint-id') || '').toLowerCase()
                          const epath = (b.getAttribute('data-endpoint-path') || '').toLowerCase()
                          return eid === target || epath === target
                        })
            if (btn && btn.getAttribute('data-endpoint-id') !== this.activeId) {
              btn.click()
            }
          }
          syncFromHash()
          window.addEventListener('hashchange', syncFromHash)
        }
      }`}
    >
      {/* Spec Selector */}
      <div class="sidebar-catalog">
        <div class="sidebar-label-row">
          <label class="sidebar-label">Specification</label>
          {!shareToken && (
            <a href="/specs" class="sidebar-manage-link" title="Manage specifications">Manage</a>
          )}
        </div>
        {specs.length > 0 ? (
          shareToken ? (
            specs.length > 1 ? (
              <select
                class="select"
                x-on:change={`window.location.href = '/shared/' + '${shareToken}' + '?specId=' + encodeURIComponent($event.target.value)`}
                name="specId"
              >
                {specs.map((s) => (
                  <option key={s.id} value={s.id} selected={s.id === activeSpecId}>
                    {s.title} ({s.version})
                  </option>
                ))}
              </select>
            ) : (
              <div class="sidebar-active-spec-pill" title={`${specs[0].title} (v${specs[0].version})`}>
                <span class="sidebar-active-spec-title">{specs[0].title}</span>
                <span class="badge badge-subtle">v{specs[0].version}</span>
              </div>
            )
          ) : (
            <select
              class="select"
              x-on:change="window.location.href = '/specs/' + encodeURIComponent($event.target.value)"
              name="specId"
            >
              {specs.map((spec) => (
                <option key={spec.id} value={spec.id} selected={spec.id === activeSpecId}>
                  {spec.title} ({spec.version}){spec.isTemporary ? ' [Sandbox]' : ''}
                </option>
              ))}
            </select>
          )
        ) : (
          <div class="sidebar-empty-label">No specifications loaded</div>
        )}
      </div>

      {/* Default Server Selector */}
      {activeSpecId && (
        <div class="sidebar-catalog sidebar-server-section">
          <div class="sidebar-label-row">
            <label class="sidebar-label">Server</label>
            <div class="sidebar-server-actions">
              <button
                type="button"
                class="sidebar-action-link sidebar-action-danger"
                x-show="isSelectedCustom"
                x-on:click="removeCustomServer()"
                title="Remove selected custom server"
                x-cloak
              >
                Remove
              </button>
              <button
                type="button"
                class="sidebar-action-link"
                x-on:click="toggleAddServer()"
                x-text="addingServer ? 'Cancel' : '+ Add'"
              >
                + Add
              </button>
            </div>
          </div>

          <select
            class="select"
            x-ref="serverSelect"
            x-model="selectedServer"
            x-on:change="selectedServer = $event.target.value; onServerChange()"
            aria-label="Default Server for Specification"
          >
            <template x-for="srv in allServers" x-bind:key="srv.url">
              <option
                x-bind:value="srv.url"
                x-text="srv.description ? (srv.url + ' — ' + srv.description) : srv.url"
                x-bind:selected="srv.url === selectedServer"
              ></option>
            </template>
          </select>

          <div class="sidebar-add-server-box" x-show="addingServer" x-cloak>
            <input
              type="text"
              class="input input-sm"
              x-model="newServerName"
              placeholder="Name (optional, e.g. Staging)"
              x-on:keydown="if ($event.key === 'Enter') { $event.preventDefault(); addCustomServer() } else if ($event.key === 'Escape') { addingServer = false }"
              aria-label="New server name"
            />
            <div class="sidebar-add-server-row">
              <input
                type="text"
                class="input input-sm font-mono"
                x-model="newServerUrl"
                x-ref="newServerInput"
                placeholder="https://api.example.com"
                x-on:keydown="if ($event.key === 'Enter') { $event.preventDefault(); addCustomServer() } else if ($event.key === 'Escape') { addingServer = false }"
                aria-label="New server URL"
              />
              <button
                type="button"
                class="btn btn-primary btn-xs"
                x-on:click="addCustomServer()"
              >
                <span>Save</span>
              </button>
            </div>
            <div class="sidebar-server-error" x-show="serverError" x-text="serverError" x-cloak></div>
          </div>
        </div>
      )}

      {/* Search */}
      <div class="sidebar-search-box">
        <form
          role="search"
          action="javascript:void(0);"
          onsubmit="event.preventDefault(); return false;"
          autocomplete="off"
          class="sidebar-search-form"
        >
          <div class="search-input-wrapper">
            <IconSearch />
            <input
              type="search"
              id="sidebar-endpoint-search"
              name="endpoint_search_query"
              placeholder="Filter endpoints..."
              class="sidebar-search-input"
              x-model="search"
              readonly={true}
              x-on:focus="$el.removeAttribute('readonly')"
              x-on:pointerdown="$el.removeAttribute('readonly')"
              x-on:blur="if (!$el.value) $el.setAttribute('readonly', 'true')"
              autocomplete="one-time-code"
              autocorrect="off"
              autocapitalize="off"
              spellcheck={false}
              data-lpignore="true"
              data-1p-ignore="true"
              data-form-type="other"
            />
          </div>
        </form>
      </div>

      {/* Endpoints List */}
      <div class="sidebar-endpoints-list">
        {Array.from(tagGroups.entries()).map(([tagName, groupEndpoints]) => (
          <div key={tagName} class="sidebar-group">
            <div class="tag-group-title">{tagName}</div>
            {groupEndpoints.map((ep) => {
              const searchHaystack = `${ep.method} ${ep.path} ${ep.summary || ''} ${tagName}`.toLowerCase()
              const isSecured = spec
                ? resolveEndpointSecurity(ep, spec).isSecured
                : Boolean(ep.security && ep.security.length > 0)

              const endpointUrl = shareToken
                ? `/api/shared/endpoint?token=${encodeURIComponent(shareToken)}&specId=${encodeURIComponent(activeSpecId || '')}&operationId=${encodeURIComponent(ep.id)}`
                : `/api/specs/endpoint?specId=${encodeURIComponent(activeSpecId || '')}&operationId=${encodeURIComponent(ep.id)}`

              return (
                <button
                  type="button"
                  key={ep.id}
                  id={`sidebar-btn-${ep.id}`}
                  data-endpoint-id={ep.id}
                  data-endpoint-path={ep.path}
                  class="sidebar-endpoint-item"
                  x-bind:class={`activeId === '${ep.id}' ? 'active' : ''`}
                  x-on:click={`activeId = '${ep.id}'; if (window.history && window.history.replaceState) { window.history.replaceState(null, '', '#' + encodeURIComponent('${ep.id}')); } else { window.location.hash = '${ep.id}'; }`}
                  hx-get={endpointUrl}
                  hx-target="#spec-detail-container"
                  hx-swap="innerHTML"
                  x-show={`search === '' || '${searchHaystack}'.includes(search.toLowerCase())`}
                >
                  <MethodBadge method={ep.method} />
                  <span class="endpoint-path">{ep.path}</span>
                  {isSecured && (
                    <span class="sidebar-endpoint-lock" title="Authentication required">
                      <IconLock width={10} height={10} />
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </aside>
  )
}
