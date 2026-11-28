import { Hono } from 'hono'
import { jsx } from 'hono/jsx'
import { mcpTokenService } from '../services/mcp-token-service'
import { McpTokenRecord } from '../db/schema'
import { AlertBox } from '../components/alert-box'
import { IconTrash, IconKey } from '../components/icons'
import { CardTable, CardEmptyState } from '../components/ui-kit'

export const mcpTokensApp = new Hono()

export function McpTokenListContent({
  tokens,
  newRawToken,
  portalOrigin
}: {
  tokens: McpTokenRecord[]
  newRawToken?: string
  portalOrigin?: string
}) {
  const mcpUrl = `${portalOrigin || 'http://localhost:3000'}/mcp`

  return (
    <div id="mcp-tokens-list-container">
      {newRawToken && (
        <div class="mcp-token-reveal-wrapper">
          <div class="mcp-token-reveal">
            <div class="mcp-token-reveal-header">
              <IconKey width={14} height={14} />
              <strong>Copy your MCP token now — it will not be shown again</strong>
            </div>
            <div class="mcp-token-value-row">
              <code class="mcp-token-code" id="new-mcp-token-val">{newRawToken}</code>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                x-on:click={`navigator.clipboard.writeText('${newRawToken}')`}
              >
                <span>Copy Token</span>
              </button>
            </div>
            <div class="mcp-config-hint">
              <span class="text-muted font-xs">IDE MCP Config (Streamable HTTP):</span>
              <pre class="mcp-config-pre">{JSON.stringify(
                {
                  mcpServers: {
                    'open-api-portal': {
                      url: mcpUrl,
                      headers: {
                        Authorization: `Bearer ${newRawToken}`
                      }
                    }
                  }
                },
                null,
                2
              )}</pre>
            </div>
          </div>
        </div>
      )}

      {tokens.length === 0 ? (
        <CardEmptyState message="No personal MCP tokens created yet." />
      ) : (
        <CardTable
          headers={[
            { label: 'Name' },
            { label: 'Prefix' },
            { label: 'Last Used' },
            { label: 'Created' },
            { label: 'Action', alignRight: true }
          ]}
        >
          {tokens.map((t) => (
            <tr>
              <td class="font-semibold text-main">{t.name}</td>
              <td>
                <span class="role-badge-mono">{t.tokenPrefix}...</span>
              </td>
              <td class="font-mono text-muted font-sm">
                {t.lastUsedAt ? new Date(t.lastUsedAt).toLocaleString() : 'Never'}
              </td>
              <td class="font-mono text-muted font-sm">
                {new Date(t.createdAt).toLocaleDateString()}
              </td>
              <td class="text-right">
                <button
                  type="button"
                  class="btn btn-danger btn-xs"
                  hx-delete={`/api/mcp-tokens/${t.id}`}
                  hx-target="#mcp-tokens-list-container"
                  hx-swap="outerHTML"
                  hx-confirm={`Revoke MCP token "${t.name}"? Any IDE using it will lose access immediately.`}
                >
                  <IconTrash width={12} height={12} />
                  <span>Revoke</span>
                </button>
              </td>
            </tr>
          ))}
        </CardTable>
      )}
    </div>
  )
}

mcpTokensApp.post('/api/mcp-tokens', async (c) => {
  const user = c.get('user')
  if (!user) return c.html(<AlertBox message="Authentication required." />, 401)

  const body = await c.req.parseBody()
  const name = String(body.name || '').trim() || 'IDE MCP Token'

  const { rawToken } = mcpTokenService.createToken(user.id, name)
  const tokens = mcpTokenService.listTokens(user.id)
  const portalOrigin = new URL(c.req.url).origin

  return c.html(
    <McpTokenListContent tokens={tokens} newRawToken={rawToken} portalOrigin={portalOrigin} />
  )
})

mcpTokensApp.delete('/api/mcp-tokens/:id', async (c) => {
  const user = c.get('user')
  if (!user) return c.html(<AlertBox message="Authentication required." />, 401)

  const tokenId = c.req.param('id')
  mcpTokenService.revokeToken(tokenId, user.id)
  const tokens = mcpTokenService.listTokens(user.id)

  return c.html(<McpTokenListContent tokens={tokens} />)
})
