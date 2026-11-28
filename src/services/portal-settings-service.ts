import { eq } from 'drizzle-orm'
import { db } from '../db/client'
import { portalSettings } from '../db/schema'

const ALLOW_PRIVATE_PROXY_KEY = 'allow_private_proxy_targets'

export class PortalSettingsService {
  public getSetting(key: string): string | null {
    const row = db
      .select()
      .from(portalSettings)
      .where(eq(portalSettings.key, key))
      .get()
    return row ? row.value : null
  }

  public setSetting(key: string, value: string): void {
    const now = new Date().toISOString()
    const existing = this.getSetting(key)
    if (existing !== null) {
      db.update(portalSettings)
        .set({ value, updatedAt: now })
        .where(eq(portalSettings.key, key))
        .run()
      return
    }

    db.insert(portalSettings)
      .values({ key, value, updatedAt: now })
      .run()
  }

  public isPrivateProxyTargetsAllowed(): boolean {
    try {
      return this.getSetting(ALLOW_PRIVATE_PROXY_KEY) === 'true'
    } catch {
      return false
    }
  }

  public setPrivateProxyTargetsAllowed(allowed: boolean): void {
    this.setSetting(ALLOW_PRIVATE_PROXY_KEY, allowed ? 'true' : 'false')
  }
}

export const portalSettingsService = new PortalSettingsService()
