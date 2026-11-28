import * as crypto from 'node:crypto'
import { and, desc, eq } from 'drizzle-orm'
import { db } from '../db/client'
import { testProfiles, TestProfileRecord } from '../db/schema'
import { encryptToken, decryptToken } from './crypto-service'
import {
  AllowedEndpointRef,
  ProfileAuthConfig,
  TestProfileInput,
  TestProfileView,
  TestProfileWithAuth
} from '../types/testing'

/**
 * Manages Test Profiles (target baseUrl, encrypted auth secrets, and allowed endpoints).
 */
export class TestProfileService {
  private parseAllowedEndpoints(json: string): AllowedEndpointRef[] {
    try {
      const parsed = JSON.parse(json) as unknown
      if (!Array.isArray(parsed)) return []
      return parsed.filter(
        (item): item is AllowedEndpointRef =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as AllowedEndpointRef).method === 'string' &&
          typeof (item as AllowedEndpointRef).path === 'string'
      )
    } catch {
      return []
    }
  }

  private decryptAuthConfig(encrypted: string): ProfileAuthConfig {
    try {
      const json = decryptToken(encrypted)
      const parsed = JSON.parse(json) as ProfileAuthConfig
      return parsed && typeof parsed.type === 'string' ? parsed : { type: 'none' }
    } catch {
      return { type: 'none' }
    }
  }

  private toView(record: TestProfileRecord, authConfig: ProfileAuthConfig): TestProfileView {
    return {
      id: record.id,
      userId: record.userId,
      name: record.name,
      specId: record.specId,
      baseUrl: record.baseUrl,
      authType: authConfig.type,
      allowedEndpoints: this.parseAllowedEndpoints(record.allowedEndpointsJson),
      mcpEnabled: record.mcpEnabled === 1,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt
    }
  }

  public listProfiles(userId: string): TestProfileView[] {
    const records = db
      .select()
      .from(testProfiles)
      .where(eq(testProfiles.userId, userId))
      .orderBy(desc(testProfiles.updatedAt))
      .all()

    return records.map((rec) => {
      const auth = this.decryptAuthConfig(rec.encryptedAuthConfig)
      return this.toView(rec, auth)
    })
  }

  public listMcpProfiles(userId: string): TestProfileView[] {
    return this.listProfiles(userId).filter((p) => p.mcpEnabled)
  }

  public getProfileWithAuth(id: string, userId: string): TestProfileWithAuth | null {
    const record = db
      .select()
      .from(testProfiles)
      .where(and(eq(testProfiles.id, id), eq(testProfiles.userId, userId)))
      .get()

    if (!record) return null
    const authConfig = this.decryptAuthConfig(record.encryptedAuthConfig)
    return {
      ...this.toView(record, authConfig),
      authConfig
    }
  }

  public createProfile(userId: string, input: TestProfileInput): TestProfileView {
    const now = new Date().toISOString()
    const normalizedBaseUrl = input.baseUrl.trim().replace(/\/+$/, '')
    const encryptedAuthConfig = encryptToken(JSON.stringify(input.authConfig))

    const record: TestProfileRecord = {
      id: `prof_${crypto.randomBytes(8).toString('hex')}`,
      userId,
      name: input.name.trim(),
      specId: input.specId.trim(),
      baseUrl: normalizedBaseUrl,
      encryptedAuthConfig,
      allowedEndpointsJson: JSON.stringify(input.allowedEndpoints),
      mcpEnabled: input.mcpEnabled ? 1 : 0,
      createdAt: now,
      updatedAt: now
    }

    db.insert(testProfiles).values(record).run()
    return this.toView(record, input.authConfig)
  }

  public updateProfile(id: string, userId: string, input: TestProfileInput): TestProfileView | null {
    const existing = this.getProfileWithAuth(id, userId)
    if (!existing) return null

    const mergedAuth = this.mergeAuthSecrets(existing.authConfig, input.authConfig)
    const now = new Date().toISOString()
    const normalizedBaseUrl = input.baseUrl.trim().replace(/\/+$/, '')

    db.update(testProfiles)
      .set({
        name: input.name.trim(),
        specId: input.specId.trim(),
        baseUrl: normalizedBaseUrl,
        encryptedAuthConfig: encryptToken(JSON.stringify(mergedAuth)),
        allowedEndpointsJson: JSON.stringify(input.allowedEndpoints),
        mcpEnabled: input.mcpEnabled ? 1 : 0,
        updatedAt: now
      })
      .where(and(eq(testProfiles.id, id), eq(testProfiles.userId, userId)))
      .run()

    return this.getProfileWithAuth(id, userId)
  }

  private mergeAuthSecrets(existing: ProfileAuthConfig, incoming: ProfileAuthConfig): ProfileAuthConfig {
    if (incoming.type !== existing.type) {
      return incoming
    }
    return {
      type: incoming.type,
      token: incoming.token?.trim() ? incoming.token : existing.token,
      apiKeyName: incoming.apiKeyName?.trim() ? incoming.apiKeyName : existing.apiKeyName,
      apiKeyIn: incoming.apiKeyIn || existing.apiKeyIn,
      apiKeyValue: incoming.apiKeyValue?.trim() ? incoming.apiKeyValue : existing.apiKeyValue,
      username: incoming.username?.trim() ? incoming.username : existing.username,
      password: incoming.password?.trim() ? incoming.password : existing.password,
      customHeaders: incoming.customHeaders
    }
  }

  public toggleMcp(id: string, userId: string, enabled: boolean): boolean {
    const res = db
      .update(testProfiles)
      .set({ mcpEnabled: enabled ? 1 : 0, updatedAt: new Date().toISOString() })
      .where(and(eq(testProfiles.id, id), eq(testProfiles.userId, userId)))
      .run()
    return res.changes > 0
  }

  public deleteProfile(id: string, userId: string): boolean {
    const res = db
      .delete(testProfiles)
      .where(and(eq(testProfiles.id, id), eq(testProfiles.userId, userId)))
      .run()
    return res.changes > 0
  }
}

export const testProfileService = new TestProfileService()
