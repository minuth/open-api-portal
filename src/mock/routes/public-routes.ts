import crypto from 'node:crypto'
import { Hono } from 'hono'
import * as jose from 'jose'
import { LoadedKeys } from '../keys'
import {
  verifyAttachedJws,
  verifyDigestHeader,
  JoseValidationError
} from '../jose-validator'

export function createPublicRoutes(keys: LoadedKeys): Hono {
  const router = new Hono()

  // 15. POST /api/v1/banking/account-statement (Bidirectional: Verify Request + Encrypt Response)
  router.post('/api/v1/banking/account-statement', async (c) => {
    const rawBody = await c.req.text()
    const sigHeader = c.req.header('X-Signature') || c.req.header('x-signature')
    const digestHeader = c.req.header('Digest') || c.req.header('digest')

    // 1. Verify Request Digest
    verifyDigestHeader(digestHeader, rawBody, 'SHA-256')

    // 2. Verify Request Signature
    if (!sigHeader) {
      throw new JoseValidationError("Missing required 'X-Signature' header", 400)
    }
    const { header: reqHeader, claims: reqClaims } = await verifyAttachedJws(sigHeader, keys.ecPublicKey, 'ES256')
    console.log(`[Mock Server] [PASS] Verified request signature for /banking/account-statement (acc: ${reqClaims.accountId})`)

    // 3. Craft Mock Statement Plaintext
    const statementData = {
      statementId: `stmt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      accountId: reqClaims.accountId || 'acc_eur_88192301',
      generatedAt: new Date().toISOString(),
      balance: 145290.4,
      currency: 'EUR',
      transactions: [
        { id: 'tx_01', date: '2026-08-05', desc: 'Payroll Settlement', amount: 8500.0, type: 'CR' },
        { id: 'tx_02', date: '2026-08-12', desc: 'AWS Cloud Services', amount: -1240.5, type: 'DR' },
        { id: 'tx_03', date: '2026-08-28', desc: 'Client Transfer FR99', amount: 43200.0, type: 'CR' }
      ]
    }

    // 4. Inner JWS: Sign statement with Bank's EC Private Key
    const encoder = new TextEncoder()
    const innerJws = await new jose.CompactSign(encoder.encode(JSON.stringify(statementData)))
      .setProtectedHeader({ alg: 'ES256', kid: 'bank-gateway-signer-2026' })
      .sign(keys.ecPrivateKey)

    // 5. Outer JWE: Encrypt inner JWS with Client's RSA Public Key (cty: JWT)
    const encryptedResponse = await new jose.CompactEncrypt(encoder.encode(innerJws))
      .setProtectedHeader({
        alg: 'RSA-OAEP-256',
        enc: 'A256GCM',
        cty: 'JWT',
        kid: 'client-receiver-key-2026'
      })
      .encrypt(keys.rsaOaepPublicKey)

    console.log(`[Mock Server] [PASS] Generated encrypted & signed JWE response for /banking/account-statement`)

    return new Response(encryptedResponse, {
      status: 200,
      headers: {
        'Content-Type': 'application/jose',
        'X-Response-Signature': innerJws
      }
    })
  })

  // 16. GET /api/v1/health (Standard Public Mock Health)
  router.get('/api/v1/health', (c) => {
    return c.json({
      status: 'pass',
      timestamp: new Date().toISOString(),
      version: '2.0.0',
      service: 'finsecure-jose-mock-gateway'
    })
  })

  // 17. POST /api/v1/documents/upload (Multipart Form: file + text input)
  router.post('/api/v1/documents/upload', async (c) => {
    let body: Record<string, unknown> = {}
    try {
      body = await c.req.parseBody()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      return c.json({ error: `Failed to parse request as multipart form-data: ${msg}` }, 400)
    }

    const title = (body['title'] as string) || ''
    const category = (body['category'] as string) || 'General'
    const file = body['file'] as File | undefined

    if (!file || typeof file !== 'object') {
      return c.json({ error: 'Missing required file field' }, 400)
    }

    return c.json({
      status: 'success',
      id: `doc_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      title,
      category,
      file: {
        name: file.name,
        size: file.size,
        type: file.type || 'application/octet-stream'
      },
      uploadedAt: new Date().toISOString()
    }, 201)
  })

  // 18. POST /api/v1/inputs/form-urlencoded
  router.post('/api/v1/inputs/form-urlencoded', async (c) => {
    const rawClone = c.req.raw.clone()
    let fields: Record<string, string | File | (string | File)[]> = {}
    try {
      fields = await c.req.parseBody()
    } catch {
      fields = {}
    }

    if (Object.keys(fields).length === 0) {
      const rawText = await rawClone.text()
      if (rawText.trim()) {
        fields = Object.fromEntries(new URLSearchParams(rawText).entries())
      }
    }

    return c.json({
      parsedFormat: 'application/x-www-form-urlencoded',
      fields,
      fieldCount: Object.keys(fields).length,
      receivedAt: new Date().toISOString()
    })
  })

  // 19. POST /api/v1/inputs/xml
  router.post('/api/v1/inputs/xml', async (c) => {
    const rawXml = (await c.req.text()).trim()
    if (!rawXml || !rawXml.startsWith('<')) {
      return c.json({ error: 'INVALID_XML', message: 'Request body must be valid XML starting with <' }, 400)
    }

    const parsedElements: Record<string, string> = {}
    const tagRegex = /<([a-zA-Z0-9_-]+)>([^<]+)<\/\1>/g
    let match: RegExpExecArray | null = tagRegex.exec(rawXml)
    while (match !== null) {
      parsedElements[match[1]] = match[2].trim()
      match = tagRegex.exec(rawXml)
    }

    return c.json({
      parsedFormat: 'application/xml',
      contentType: c.req.header('content-type') || 'application/xml',
      rawLength: rawXml.length,
      parsedElements,
      rawPreview: rawXml.slice(0, 300)
    })
  })

  // 20. POST /api/v1/inputs/multi-format
  router.post('/api/v1/inputs/multi-format', async (c) => {
    const ct = (c.req.header('content-type') || 'text/plain').toLowerCase()
    let parsedData: unknown

    if (ct.includes('application/json')) {
      try {
        parsedData = await c.req.json()
      } catch {
        parsedData = null
      }
    } else if (ct.includes('application/x-www-form-urlencoded') || ct.includes('multipart/form-data')) {
      const rawBody = await c.req.parseBody()
      const formatted: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(rawBody)) {
        formatted[k] = typeof v === 'object' && v !== null && 'name' in v
          ? { fileName: v.name, size: v.size, type: v.type }
          : v
      }
      parsedData = formatted
    } else if (ct.includes('xml')) {
      const rawXml = await c.req.text()
      const parsedElements: Record<string, string> = {}
      const tagRegex = /<([a-zA-Z0-9_-]+)>([^<]+)<\/\1>/g
      let match: RegExpExecArray | null = tagRegex.exec(rawXml)
      while (match !== null) {
        parsedElements[match[1]] = match[2].trim()
        match = tagRegex.exec(rawXml)
      }
      parsedData = { rawLength: rawXml.length, parsedElements, rawPreview: rawXml.slice(0, 300) }
    } else {
      parsedData = await c.req.text()
    }

    return c.json({
      detectedContentType: ct,
      parsedData,
      receivedAt: new Date().toISOString()
    })
  })

  // 21. GET /api/v1/inputs/params/:itemId
  router.get('/api/v1/inputs/params/:itemId', (c) => {
    const itemId = c.req.param('itemId')
    const filter = c.req.query('filter') || null
    const limit = c.req.query('limit')
    const includeArchived = c.req.query('includeArchived')

    return c.json({
      itemId,
      queryParams: {
        filter,
        limit: Number(limit || 10),
        includeArchived: includeArchived === 'true'
      },
      headers: {
        xRequestId: c.req.header('X-Request-ID') || null,
        xClientEnv: c.req.header('X-Client-Env') || null
      }
    })
  })

  // Public JWKS Discovery: GET /.well-known/jwks.json
  router.get('/.well-known/jwks.json', (c) => {
    return c.json({
      keys: [
        { ...keys.rsaPublicJwk, use: 'sig', alg: 'RS256' },
        { ...keys.ecPublicJwk, use: 'sig', alg: 'ES256' }
      ]
    })
  })

  return router
}
