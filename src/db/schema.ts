import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core'

export const gitTokens = sqliteTable('git_tokens', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  provider: text('provider').notNull(), // 'github' | 'gitlab'
  encryptedToken: text('encrypted_token').notNull(), // Unified format: "iv.ciphertext.tag"
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
})

export const gitSources = sqliteTable('git_sources', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  provider: text('provider').notNull(), // 'github' | 'gitlab'
  repoUrl: text('repo_url').notNull(),
  filePath: text('file_path').notNull(),
  branch: text('branch').notNull().default('main'),
  tokenId: text('token_id').references(() => gitTokens.id, { onDelete: 'set null' }),
  cachedSpecId: text('cached_spec_id').notNull(),
  lastFetchedAt: text('last_fetched_at').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
})

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull(), // 'admin' | 'editor' | 'viewer'
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
})

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull()
})

export const sharedLinks = sqliteTable('shared_links', {
  id: text('id').primaryKey(),
  token: text('token').notNull().unique(),
  specId: text('spec_id').notNull(),
  specTitle: text('spec_title').notNull(),
  createdById: text('created_by_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: text('expires_at'),
  createdAt: text('created_at').notNull(),
  lastAccessedAt: text('last_accessed_at'),
  isActive: integer('is_active').notNull().default(1),
  allowSandboxUpload: integer('allow_sandbox_upload').notNull().default(0),
  alias: text('alias').unique()
})

export const mcpTokens = sqliteTable('mcp_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  tokenPrefix: text('token_prefix').notNull(),
  lastUsedAt: text('last_used_at'),
  createdAt: text('created_at').notNull()
})

export const testProfiles = sqliteTable('test_profiles', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  specId: text('spec_id').notNull(),
  baseUrl: text('base_url').notNull(),
  encryptedAuthConfig: text('encrypted_auth_config').notNull(),
  allowedEndpointsJson: text('allowed_endpoints_json').notNull(),
  mcpEnabled: integer('mcp_enabled').notNull().default(1),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
})

export const testRuns = sqliteTable('test_runs', {
  id: text('id').primaryKey(),
  profileId: text('profile_id').notNull().references(() => testProfiles.id, { onDelete: 'cascade' }),
  suiteId: text('suite_id').references(() => testSuites.id, { onDelete: 'set null' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  triggeredBy: text('triggered_by').notNull(), // 'mcp' | 'ui'
  scenariosJson: text('scenarios_json').notNull(),
  resultsJson: text('results_json').notNull(),
  passedCount: integer('passed_count').notNull().default(0),
  failedCount: integer('failed_count').notNull().default(0),
  durationMs: integer('duration_ms').notNull().default(0),
  createdAt: text('created_at').notNull()
})

export const testSuites = sqliteTable('test_suites', {
  id: text('id').primaryKey(),
  profileId: text('profile_id').notNull().references(() => testProfiles.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  mode: text('mode').notNull().default('manual'), // 'manual' | 'mcp'
  allowedEndpointsJson: text('allowed_endpoints_json').notNull().default('[]'),
  scenariosJson: text('scenarios_json').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull()
})

export const requestHistory = sqliteTable('request_history', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  specId: text('spec_id').notNull().default(''),
  endpointId: text('endpoint_id').notNull().default(''),
  method: text('method').notNull(),
  pathTemplate: text('path_template').notNull(),
  baseUrl: text('base_url').notNull(),
  targetUrl: text('target_url').notNull(),
  statusCode: integer('status_code').notNull(),
  statusText: text('status_text').notNull(),
  latencyMs: integer('latency_ms').notNull().default(0),
  pathParamsJson: text('path_params_json').notNull().default('{}'),
  queryParamsJson: text('query_params_json').notNull().default('{}'),
  requestHeadersJson: text('request_headers_json').notNull().default('{}'),
  requestBody: text('request_body').notNull().default(''),
  responseHeadersJson: text('response_headers_json').notNull().default('{}'),
  responseBody: text('response_body').notNull().default(''),
  createdAt: text('created_at').notNull()
})

export const portalSettings = sqliteTable('portal_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull()
})

export type UserRole = 'admin' | 'editor' | 'viewer'

export type GitTokenRecord = typeof gitTokens.$inferSelect
export type NewGitTokenRecord = typeof gitTokens.$inferInsert

export type GitSourceRecord = typeof gitSources.$inferSelect
export type NewGitSourceRecord = typeof gitSources.$inferInsert

export type UserRecord = typeof users.$inferSelect
export type NewUserRecord = typeof users.$inferInsert

export type SessionRecord = typeof sessions.$inferSelect
export type NewSessionRecord = typeof sessions.$inferInsert

export type SharedLinkRecord = typeof sharedLinks.$inferSelect
export type NewSharedLinkRecord = typeof sharedLinks.$inferInsert

export type McpTokenRecord = typeof mcpTokens.$inferSelect
export type NewMcpTokenRecord = typeof mcpTokens.$inferInsert

export type TestProfileRecord = typeof testProfiles.$inferSelect
export type NewTestProfileRecord = typeof testProfiles.$inferInsert

export type TestRunRecord = typeof testRuns.$inferSelect
export type NewTestRunRecord = typeof testRuns.$inferInsert

export type TestSuiteRecord = typeof testSuites.$inferSelect
export type NewTestSuiteRecord = typeof testSuites.$inferInsert

export type RequestHistoryRecord = typeof requestHistory.$inferSelect
export type NewRequestHistoryRecord = typeof requestHistory.$inferInsert

