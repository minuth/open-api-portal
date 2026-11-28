import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { isPrivateOrReservedIp, validateProxyTargetUrl } from '../src/utils/ssrf-guard'
import { encryptToken, decryptToken, getAppSecret } from '../src/services/crypto-service'
import { LocalStorageProvider } from '../src/services/storage-service'
import { SpecParserService } from '../src/services/spec-parser'
import { UserService } from '../src/services/user-service'
import { buildCurlSnippet, buildFetchSnippet, buildAxiosSnippet } from '../src/utils/snippet-generator'
import { sanitizeHeaders } from '../src/services/request-history-service'
import { portalSettingsService } from '../src/services/portal-settings-service'
import { initDatabase } from '../src/db/client'
import { renderMarkdown } from '../src/components/markdown-content'
import { SsrfBlockedError, StorageError } from '../src/types/errors'
import { buildCurlSnippet, buildFetchSnippet, buildAxiosSnippet } from '../src/utils/snippet-generator'

test('ssrf-guard: identifies private, loopback, and metadata IPs', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true)
  assert.equal(isPrivateOrReservedIp('10.0.0.5'), true)
  assert.equal(isPrivateOrReservedIp('172.16.0.1'), true)
  assert.equal(isPrivateOrReservedIp('192.168.1.1'), true)
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true)
  assert.equal(isPrivateOrReservedIp('0.0.0.0'), true)
  assert.equal(isPrivateOrReservedIp('::1'), true)
  assert.equal(isPrivateOrReservedIp('fe80::1'), true)
  assert.equal(isPrivateOrReservedIp('fc00::1'), true)
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true)
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false)
  assert.equal(isPrivateOrReservedIp('1.1.1.1'), false)
})

test('ssrf-guard: blocks private and non-HTTP targets by default', async () => {
  initDatabase()
  const prev = portalSettingsService.isPrivateProxyTargetsAllowed()

  try {
    portalSettingsService.setPrivateProxyTargetsAllowed(false)
    await assert.rejects(() => validateProxyTargetUrl('http://127.0.0.1:3000/api'), SsrfBlockedError)
    await assert.rejects(() => validateProxyTargetUrl('http://169.254.169.254/latest/meta-data/'), SsrfBlockedError)
    await assert.rejects(() => validateProxyTargetUrl('file:///etc/passwd'), SsrfBlockedError)
  } finally {
    portalSettingsService.setPrivateProxyTargetsAllowed(prev)
  }
})

test('crypto-service: round-trip encryption and production secret enforcement', () => {
  const prevEnv = process.env.NODE_ENV
  const prevSecret = process.env.ENCRYPTION_SECRET

  try {
    process.env.NODE_ENV = 'development'
    delete process.env.ENCRYPTION_SECRET
    const encrypted = encryptToken('ghp_example_secret_token')
    assert.equal(decryptToken(encrypted), 'ghp_example_secret_token')

    process.env.NODE_ENV = 'production'
    assert.throws(() => getAppSecret(), /ENCRYPTION_SECRET environment variable is required/)

    process.env.ENCRYPTION_SECRET = 'too-short'
    assert.throws(() => getAppSecret(), /at least 32 characters/)

    process.env.ENCRYPTION_SECRET = '12345678901234567890123456789012'
    assert.equal(getAppSecret(), '12345678901234567890123456789012')
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = prevEnv

    if (prevSecret === undefined) delete process.env.ENCRYPTION_SECRET
    else process.env.ENCRYPTION_SECRET = prevSecret
  }
})

test('storage-service: prevents path traversal and persists valid specs', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oap-storage-test-'))
  const provider = new LocalStorageProvider(new SpecParserService(), tmpDir)
  const sampleYaml = [
    'openapi: 3.0.3',
    'info:',
    '  title: Unit Test API',
    '  version: 1.0.0',
    'paths:',
    '  /ping:',
    '    get:',
    '      responses:',
    '        "200":',
    '          description: OK'
  ].join('\n')

  try {
    await assert.rejects(() => provider.saveSpec('..', sampleYaml), StorageError)
    assert.equal(await provider.getSpec('../secret'), null)
    assert.equal(await provider.deleteSpec('../../secret'), false)

    const saved = await provider.saveSpec('unit-test-api.yaml', sampleYaml)
    assert.equal(saved.id, 'unit-test-api')
    assert.equal(saved.endpoints.length, 1)

    const fetched = await provider.getSpec('unit-test-api')
    assert.ok(fetched)
    assert.equal(fetched.title, 'Unit Test API')

    assert.equal(await provider.deleteSpec('unit-test-api'), true)
    assert.equal(await provider.getSpec('unit-test-api'), null)
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
})

test('user-service: supports scrypt hashing and legacy PBKDF2 verification', () => {
  const service = new UserService()
  const scryptHash = service.hashPassword('my-secure-pass')
  assert.ok(scryptHash.startsWith('scrypt:'))
  assert.equal(service.verifyPassword('my-secure-pass', scryptHash), true)
  assert.equal(service.verifyPassword('wrong-pass', scryptHash), false)

  // Legacy PBKDF2 format ("salt:hash")
  const salt = '0123456789abcdef0123456789abcdef'
  const legacyDigest = crypto.pbkdf2Sync('legacy-pass', salt, 1000, 64, 'sha512').toString('hex')
  const legacyHash = `${salt}:${legacyDigest}`
  assert.equal(service.verifyPassword('legacy-pass', legacyHash), true)
  assert.equal(service.verifyPassword('wrong-pass', legacyHash), false)
})

test('snippet-generator: builds cURL, fetch, and axios snippets', () => {
  const req = {
    method: 'POST',
    url: 'https://api.example.com/v1/orders?dryRun=true',
    headers: {
      Authorization: 'Bearer tok_123',
      'Content-Type': 'application/json',
      Host: 'api.example.com'
    },
    body: '{"amount":100}',
    rawHttp: '',
    curlCommand: ''
  }

  const curl = buildCurlSnippet(req)
  assert.ok(curl.includes("curl -X POST 'https://api.example.com/v1/orders?dryRun=true'"))
  assert.ok(curl.includes("-H 'Authorization: Bearer tok_123'"))
  assert.ok(!curl.includes('Host:'))
  assert.ok(curl.includes(`--data-raw '{"amount":100}'`))

  const fetchCode = buildFetchSnippet(req)
  assert.ok(fetchCode.includes('await fetch("https://api.example.com/v1/orders?dryRun=true"'))
  assert.ok(fetchCode.includes('"Authorization": "Bearer tok_123"'))

  const axiosCode = buildAxiosSnippet(req)
  assert.ok(axiosCode.includes('axios.request('))
  assert.ok(axiosCode.includes('"amount": 100'))
})

test('storage-service: imports OpenAPI JSON specs cleanly', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oap-json-test-'))
  const provider = new LocalStorageProvider(new SpecParserService(), tmpDir)
  const jsonSpec = JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'JSON Petstore', version: '2.0.0' },
    paths: {
      '/pets': {
        get: {
          responses: {
            '200': { description: 'List pets' }
          }
        }
      }
    }
  })

  try {
    const doc = await provider.saveSpec('petstore.json', jsonSpec)
    assert.equal(doc.id, 'petstore')
    assert.equal(doc.title, 'JSON Petstore')
    assert.equal(doc.endpoints.length, 1)

    const loaded = await provider.getSpec('petstore')
    assert.ok(loaded)
    assert.equal(loaded.title, 'JSON Petstore')
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
})

test('markdown-content: sanitizes XSS payloads while preserving safe markdown', () => {
  const xssInput = [
    '# Safe Title',
    '<script>alert(1)</script>',
    '<svg onload="alert(1)"></svg>',
    '<svg/onload=alert(1)>',
    '<iframe src="javascript:alert(1)"></iframe>',
    '<img src="x" onerror="alert(1)">',
    '[bad1](javascript:alert(1))',
    '[bad2](JaVaScRiPt&#58;alert(1))',
    '[good](https://example.com/docs)'
  ].join('\n\n')

  const rendered = renderMarkdown(xssInput)
  assert.ok(rendered.includes('<h1>Safe Title</h1>'))
  assert.ok(!rendered.includes('<script'))
  assert.ok(!rendered.includes('<svg'))
  assert.ok(!rendered.includes('<iframe'))
  assert.ok(!rendered.includes('<img'))
  assert.ok(!rendered.includes('onerror'))
  assert.ok(rendered.includes('&lt;svg/onload=alert(1)&gt;'))
  assert.ok(!rendered.toLowerCase().includes('javascript:'))
  assert.ok(rendered.includes('href="https://example.com/docs"'))
})

test('request-history: redacts sensitive headers before persistence', () => {
  const sanitized = sanitizeHeaders({
    Authorization: 'Bearer secret',
    'X-API-Key': 'key_123',
    Cookie: 'session=abc',
    'Content-Type': 'application/json'
  })

  assert.equal(sanitized.Authorization, '[REDACTED]')
  assert.equal(sanitized['X-API-Key'], '[REDACTED]')
  assert.equal(sanitized.Cookie, '[REDACTED]')
  assert.equal(sanitized['Content-Type'], 'application/json')
})

test('portal-settings: proxy SSRF policy defaults to disabled and persists admin toggle', async () => {
  initDatabase()
  const prev = portalSettingsService.isPrivateProxyTargetsAllowed()

  try {
    portalSettingsService.setPrivateProxyTargetsAllowed(false)
    assert.equal(portalSettingsService.isPrivateProxyTargetsAllowed(), false)
    await assert.rejects(() => validateProxyTargetUrl('http://127.0.0.1:3000/api/v1/health'), SsrfBlockedError)

    portalSettingsService.setPrivateProxyTargetsAllowed(true)
    assert.equal(portalSettingsService.isPrivateProxyTargetsAllowed(), true)
    const allowed = await validateProxyTargetUrl('http://127.0.0.1:3000/api/v1/health')
    assert.equal(allowed.hostname, '127.0.0.1')
  } finally {
    portalSettingsService.setPrivateProxyTargetsAllowed(prev)
  }
})

test('snippet-generator: builds cURL, fetch, and axios snippets', () => {
  const req = {
    method: 'POST',
    url: 'https://api.example.com/v1/items?active=true',
    headers: {
      Authorization: 'Bearer tok_123',
      'Content-Type': 'application/json',
      Host: 'api.example.com'
    },
    body: '{"name":"widget"}',
    rawHttp: '',
    curlCommand: ''
  }

  const curl = buildCurlSnippet(req)
  assert.ok(curl.includes("curl -X POST 'https://api.example.com/v1/items?active=true'"))
  assert.ok(curl.includes("-H 'Authorization: Bearer tok_123'"))
  assert.ok(!curl.includes('Host:'))
  assert.ok(curl.includes('--data-raw \'{"name":"widget"}\''))

  const fetchCode = buildFetchSnippet(req)
  assert.ok(fetchCode.includes('await fetch("https://api.example.com/v1/items?active=true"'))
  assert.ok(fetchCode.includes('"Authorization": "Bearer tok_123"'))

  const axiosCode = buildAxiosSnippet(req)
  assert.ok(axiosCode.includes('axios.request('))
  assert.ok(axiosCode.includes('"method": "post"'))
  assert.ok(axiosCode.includes('"name": "widget"'))
})

test('storage-service: converts and saves JSON OpenAPI specs cleanly', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oap-json-test-'))
  const provider = new LocalStorageProvider(new SpecParserService(), tmpDir)
  const sampleJson = JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'JSON Petstore', version: '2.0.0' },
    paths: {
      '/pets': {
        get: {
          responses: { '200': { description: 'OK' } }
        }
      }
    }
  })

  try {
    const saved = await provider.saveSpec('petstore.json', sampleJson)
    assert.equal(saved.id, 'petstore')
    assert.equal(saved.title, 'JSON Petstore')
    assert.equal(saved.endpoints.length, 1)
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
})
