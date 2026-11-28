import * as crypto from 'node:crypto'
import { and, desc, eq } from 'drizzle-orm'
import { db } from '../db/client'
import { mcpTokens, McpTokenRecord, users, UserRecord } from '../db/schema'

export interface CreatedMcpToken {
  record: McpTokenRecord
  rawToken: string
}

/**
 * Manages personal MCP access tokens (one-time reveal, SHA-256 hashed at rest).
 */
export class McpTokenService {
  private hashToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex')
  }

  public createToken(userId: string, name: string): CreatedMcpToken {
    const trimmedName = name.trim() || 'Default MCP Token'
    const rawToken = `oap_mcp_${crypto.randomBytes(24).toString('hex')}`
    const tokenHash = this.hashToken(rawToken)
    const tokenPrefix = rawToken.slice(0, 14)
    const now = new Date().toISOString()

    const newRecord: McpTokenRecord = {
      id: crypto.randomUUID(),
      userId,
      name: trimmedName,
      tokenHash,
      tokenPrefix,
      lastUsedAt: null,
      createdAt: now
    }

    db.insert(mcpTokens).values(newRecord).run()
    return { record: newRecord, rawToken }
  }

  public listTokens(userId: string): McpTokenRecord[] {
    return db
      .select()
      .from(mcpTokens)
      .where(eq(mcpTokens.userId, userId))
      .orderBy(desc(mcpTokens.createdAt))
      .all()
  }

  public revokeToken(tokenId: string, userId: string): boolean {
    const res = db
      .delete(mcpTokens)
      .where(and(eq(mcpTokens.id, tokenId), eq(mcpTokens.userId, userId)))
      .run()
    return res.changes > 0
  }

  public verifyToken(rawToken: string): UserRecord | null {
    if (!rawToken.startsWith('oap_mcp_')) {
      return null
    }
    const tokenHash = this.hashToken(rawToken)
    const tokenRecord = db
      .select()
      .from(mcpTokens)
      .where(eq(mcpTokens.tokenHash, tokenHash))
      .get()

    if (!tokenRecord) {
      return null
    }

    const userRecord = db
      .select()
      .from(users)
      .where(eq(users.id, tokenRecord.userId))
      .get()

    if (!userRecord) {
      return null
    }

    db.update(mcpTokens)
      .set({ lastUsedAt: new Date().toISOString() })
      .where(eq(mcpTokens.id, tokenRecord.id))
      .run()

    return userRecord
  }
}

export const mcpTokenService = new McpTokenService()
