import crypto from 'node:crypto'
import { Context, Hono, Next } from 'hono'

async function requireBearerAuth(c: Context, next: Next) {
  const authHeader = (c.req.header('Authorization') || c.req.header('authorization') || '').trim()
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return c.json(
      {
        error: 'UNAUTHORIZED',
        message: "Missing or invalid authentication credentials. Provide 'Authorization: Bearer <token>' header."
      },
      401
    )
  }

  const token = authHeader.slice(7).trim()
  if (!token) {
    return c.json(
      {
        error: 'UNAUTHORIZED',
        message: 'Bearer token value cannot be empty.'
      },
      401
    )
  }

  return next()
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

const VALID_ROLES = new Set(['system', 'user', 'assistant'])

function validateChatCompletionBody(body: unknown): { valid: true; model: string; messages: ChatMessage[] } | { valid: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, error: 'Request body must be a JSON object.' }
  }

  const record = body as Record<string, unknown>
  if (typeof record.model !== 'string' || record.model.trim() === '') {
    return { valid: false, error: 'Missing or invalid required field: "model" must be a non-empty string.' }
  }

  if (!Array.isArray(record.messages) || record.messages.length === 0) {
    return { valid: false, error: 'Missing or invalid required field: "messages" must be a non-empty array.' }
  }

  for (const item of record.messages) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { valid: false, error: 'Each item in "messages" must be an object with "role" and "content".' }
    }
    const msg = item as Record<string, unknown>
    if (typeof msg.role !== 'string' || !VALID_ROLES.has(msg.role) || typeof msg.content !== 'string') {
      return { valid: false, error: 'Each message must include a valid "role" (system|user|assistant) and string "content".' }
    }
  }

  return { valid: true, model: record.model, messages: record.messages as ChatMessage[] }
}

export function createAiPlatformRoutes(): Hono {
  const router = new Hono()

  // 1. POST /api/v1/chat/completions
  router.post('/api/v1/chat/completions', requireBearerAuth, async (c) => {
    let rawBody: unknown
    try {
      rawBody = await c.req.json()
    } catch {
      return c.json({ error: 'Invalid or unparseable JSON body.' }, 400)
    }

    const validation = validateChatCompletionBody(rawBody)
    if (!validation.valid) {
      return c.json({ error: validation.error }, 400)
    }

    const { model, messages } = validation
    const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user')?.content || 'Hello!'

    const sampleAnswers: Record<string, string> = {
      default: `Zero-trust request signing commonly utilizes JSON Web Signatures (RFC 7515) with an asymmetric key (such as RS256 or ES256). The caller signs the HTTP payload and includes the detached signature and an RFC 3230 Digest header.`,
      greeting: `Hello! I am Cortex AI, ready to assist with API design, cryptography, and enterprise development.`,
      code: `\`\`\`json\n{\n  "status": "success",\n  "message": "Sample code generation completed"\n}\n\`\`\``
    }

    let responseContent = sampleAnswers.default
    if (String(lastUserMessage).toLowerCase().includes('hello') || String(lastUserMessage).toLowerCase().includes('hi')) {
      responseContent = sampleAnswers.greeting
    }

    return c.json({
      id: `chatcmpl_${crypto.randomBytes(6).toString('hex')}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: responseContent
          },
          finish_reason: 'stop'
        }
      ],
      usage: {
        prompt_tokens: 18,
        completion_tokens: 54,
        total_tokens: 72
      }
    })
  })

  // 2. POST /api/v1/embeddings
  router.post('/api/v1/embeddings', requireBearerAuth, async (c) => {
    let body: Record<string, unknown> = {}
    try {
      body = await c.req.json()
    } catch {
      body = {}
    }

    const model = String(body.model || 'text-embedding-3-small')
    const sampleVector = [
      0.0124, -0.0432, 0.0891, -0.0041, 0.0512, 0.0218, -0.0712, 0.0349, -0.0118, 0.0632
    ]

    return c.json({
      object: 'list',
      data: [
        {
          index: 0,
          embedding: sampleVector
        }
      ],
      model,
      usage: {
        prompt_tokens: 9,
        total_tokens: 9
      }
    })
  })

  // 3. GET /api/v1/models
  router.get('/api/v1/models', requireBearerAuth, (c) => {
    return c.json({
      object: 'list',
      data: [
        {
          id: 'cortex-chat-v2',
          ownedBy: 'cortex-ai',
          contextWindow: 128000,
          supportsVision: true,
          supportsToolUse: true
        },
        {
          id: 'cortex-fast-mini',
          ownedBy: 'cortex-ai',
          contextWindow: 64000,
          supportsVision: false,
          supportsToolUse: true
        },
        {
          id: 'text-embedding-3-small',
          ownedBy: 'cortex-ai',
          contextWindow: 8192,
          supportsVision: false,
          supportsToolUse: false
        }
      ]
    })
  })

  // 4. GET /api/v1/usage
  router.get('/api/v1/usage', requireBearerAuth, (c) => {
    return c.json({
      organizationId: 'org_cortex_enterprise_01',
      tier: 'Scale Tier 4',
      currentPeriodUsageTokens: 2450890,
      monthlyLimitTokens: 10000000,
      rateLimitRpm: 5000,
      balanceRemainingUsd: 412.5
    })
  })

  return router
}
