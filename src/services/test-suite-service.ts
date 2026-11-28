import * as crypto from 'node:crypto'
import { and, desc, eq } from 'drizzle-orm'
import { db } from '../db/client'
import { testRuns, testSuites, TestRunRecord, TestSuiteRecord } from '../db/schema'
import { AllowedEndpointRef, TestScenarioInput } from '../types/testing'

export type TestSuiteMode = 'manual' | 'mcp'

/**
 * Manages persisted test suites (manual, MCP-scoped, and suites promoted from runs).
 */
export class TestSuiteService {
  public listSuites(userId: string, profileId?: string): TestSuiteRecord[] {
    const condition = profileId
      ? and(eq(testSuites.userId, userId), eq(testSuites.profileId, profileId))
      : eq(testSuites.userId, userId)

    return db
      .select()
      .from(testSuites)
      .where(condition)
      .orderBy(desc(testSuites.updatedAt))
      .all()
  }

  public listMcpSuites(userId: string, profileId?: string): TestSuiteRecord[] {
    const condition = profileId
      ? and(eq(testSuites.userId, userId), eq(testSuites.profileId, profileId), eq(testSuites.mode, 'mcp'))
      : and(eq(testSuites.userId, userId), eq(testSuites.mode, 'mcp'))

    return db
      .select()
      .from(testSuites)
      .where(condition)
      .orderBy(desc(testSuites.updatedAt))
      .all()
  }

  public getSuite(id: string, userId: string): TestSuiteRecord | null {
    const row = db
      .select()
      .from(testSuites)
      .where(and(eq(testSuites.id, id), eq(testSuites.userId, userId)))
      .get()
    return row || null
  }

  public createSuiteFromRun(runId: string, userId: string, name: string): TestSuiteRecord | null {
    const run = db
      .select()
      .from(testRuns)
      .where(and(eq(testRuns.id, runId), eq(testRuns.userId, userId)))
      .get()

    if (!run) return null

    const now = new Date().toISOString()
    const record: TestSuiteRecord = {
      id: `suite_${crypto.randomBytes(8).toString('hex')}`,
      profileId: run.profileId,
      userId,
      name: name.trim() || `Suite from ${run.id}`,
      mode: 'manual',
      allowedEndpointsJson: '[]',
      scenariosJson: run.scenariosJson,
      createdAt: now,
      updatedAt: now
    }

    db.insert(testSuites).values(record).run()
    return record
  }

  public createSuite(
    userId: string,
    profileId: string,
    name: string,
    scenarios: TestScenarioInput[],
    mode: TestSuiteMode = 'manual',
    allowedEndpoints: AllowedEndpointRef[] = []
  ): TestSuiteRecord {
    const now = new Date().toISOString()
    const record: TestSuiteRecord = {
      id: `suite_${crypto.randomBytes(8).toString('hex')}`,
      profileId,
      userId,
      name: name.trim() || 'Untitled Test Suite',
      mode,
      allowedEndpointsJson: JSON.stringify(allowedEndpoints),
      scenariosJson: JSON.stringify(scenarios),
      createdAt: now,
      updatedAt: now
    }

    db.insert(testSuites).values(record).run()
    return record
  }

  public updateSuite(
    id: string,
    userId: string,
    profileId: string,
    name: string,
    scenarios: TestScenarioInput[],
    mode: TestSuiteMode = 'manual',
    allowedEndpoints: AllowedEndpointRef[] = []
  ): TestSuiteRecord | null {
    const existing = this.getSuite(id, userId)
    if (!existing) return null

    const now = new Date().toISOString()
    const updatedName = name.trim() || existing.name
    const scenariosJson = JSON.stringify(scenarios)
    const allowedEndpointsJson = JSON.stringify(allowedEndpoints)

    db.update(testSuites)
      .set({
        profileId,
        name: updatedName,
        mode,
        allowedEndpointsJson,
        scenariosJson,
        updatedAt: now
      })
      .where(and(eq(testSuites.id, id), eq(testSuites.userId, userId)))
      .run()

    return {
      ...existing,
      profileId,
      name: updatedName,
      mode,
      allowedEndpointsJson,
      scenariosJson,
      updatedAt: now
    }
  }

  public parseAllowedEndpoints(allowedEndpointsJson: string): AllowedEndpointRef[] {
    try {
      const parsed = JSON.parse(allowedEndpointsJson) as unknown
      return Array.isArray(parsed) ? (parsed as AllowedEndpointRef[]) : []
    } catch {
      return []
    }
  }

  public parseScenarios(scenariosJson: string): TestScenarioInput[] {
    try {
      const parsed = JSON.parse(scenariosJson) as unknown
      return Array.isArray(parsed) ? (parsed as TestScenarioInput[]) : []
    } catch {
      return []
    }
  }

  public deleteSuite(id: string, userId: string): boolean {
    const res = db
      .delete(testSuites)
      .where(and(eq(testSuites.id, id), eq(testSuites.userId, userId)))
      .run()
    return res.changes > 0
  }

  public listRuns(userId: string, profileId?: string, limit = 20): TestRunRecord[] {
    const condition = profileId
      ? and(eq(testRuns.userId, userId), eq(testRuns.profileId, profileId))
      : eq(testRuns.userId, userId)

    return db
      .select()
      .from(testRuns)
      .where(condition)
      .orderBy(desc(testRuns.createdAt))
      .limit(limit)
      .all()
  }

  public listRunsBySuite(userId: string, suiteId: string, limit = 20): TestRunRecord[] {
    return db
      .select()
      .from(testRuns)
      .where(and(eq(testRuns.userId, userId), eq(testRuns.suiteId, suiteId)))
      .orderBy(desc(testRuns.createdAt))
      .limit(limit)
      .all()
  }

  public getRun(runId: string, userId: string): TestRunRecord | null {
    const row = db
      .select()
      .from(testRuns)
      .where(and(eq(testRuns.id, runId), eq(testRuns.userId, userId)))
      .get()
    return row || null
  }
}

export const testSuiteService = new TestSuiteService()
