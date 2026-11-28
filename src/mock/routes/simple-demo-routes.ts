import crypto from 'node:crypto'
import { Context, Hono, Next } from 'hono'

interface TodoItem {
  id: string
  title: string
  priority: 'low' | 'medium' | 'high'
  completed: boolean
  createdAt: string
}

interface StoreProduct {
  id: string
  name: string
  category: 'hardware' | 'software' | 'accessories'
  price: number
  currency: string
  inStock: boolean
  createdAt: string
}

function createSeedTodos(): TodoItem[] {
  return [
    {
      id: 'todo_1',
      title: 'Inspect OpenAPI request input parsing',
      priority: 'high',
      completed: false,
      createdAt: '2026-10-01T09:00:00Z'
    },
    {
      id: 'todo_2',
      title: 'Verify E2E multi-step scenario chaining',
      priority: 'medium',
      completed: true,
      createdAt: '2026-10-02T10:30:00Z'
    },
    {
      id: 'todo_3',
      title: 'Document public endpoints without auth',
      priority: 'low',
      completed: false,
      createdAt: '2026-10-03T14:15:00Z'
    }
  ]
}

function createSeedProducts(): StoreProduct[] {
  return [
    {
      id: 'prod_1',
      name: 'Mechanical Keycap Set',
      category: 'hardware',
      price: 49.5,
      currency: 'USD',
      inStock: true,
      createdAt: '2026-10-01T08:00:00Z'
    },
    {
      id: 'prod_2',
      name: 'API Gateway Pro License',
      category: 'software',
      price: 199.0,
      currency: 'USD',
      inStock: true,
      createdAt: '2026-10-05T12:00:00Z'
    },
    {
      id: 'prod_3',
      name: 'USB-C Braided Cable',
      category: 'accessories',
      price: 14.99,
      currency: 'USD',
      inStock: false,
      createdAt: '2026-10-08T16:45:00Z'
    }
  ]
}

function parseBasicAuth(authHeader: string): string | null {
  if (!authHeader.toLowerCase().startsWith('basic ')) return null
  const b64 = authHeader.slice(6).trim()
  if (!b64) return null

  try {
    const decoded = Buffer.from(b64, 'base64').toString('utf8')
    const colonIdx = decoded.indexOf(':')
    if (colonIdx === -1) return decoded.trim() && decoded.trim() !== 'invalid' ? 'basic' : null
    const user = decoded.slice(0, colonIdx).trim()
    const pass = decoded.slice(colonIdx + 1).trim()
    if (!user && !pass) return null
    if (user === 'invalid' && pass === 'invalid') return null
    return `basic:${user}`
  } catch {
    return null
  }
}

function detectStoreAuth(c: Context): string | null {
  const authHeader = (c.req.header('Authorization') || c.req.header('authorization') || '').trim()
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim()
    if (token && token !== 'invalid') return `bearer`
  }

  const headerApiKey = (c.req.header('X-API-KEY') || c.req.header('x-api-key') || '').trim()
  const queryApiKey = (c.req.query('api_key') || '').trim()
  const apiKey = headerApiKey || queryApiKey
  if (apiKey && apiKey !== 'invalid') return `apiKey`

  return parseBasicAuth(authHeader)
}

async function requireStoreAuth(c: Context, next: Next): Promise<Response | void> {
  const authMethod = detectStoreAuth(c)
  if (!authMethod) {
    return c.json(
      {
        error: 'UNAUTHORIZED',
        message: "Provide 'Authorization: Bearer demo-bearer-token', 'X-API-KEY: demo-api-key', or Basic Auth (admin / password123)."
      },
      401
    )
  }

  return next()
}

async function parseJsonOrFormBody(c: Context): Promise<Record<string, unknown>> {
  const contentType = (c.req.header('content-type') || '').toLowerCase()
  const rawText = await c.req.text()
  if (!rawText.trim()) return {}

  if (contentType.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(rawText).entries())
  }

  try {
    const parsed = JSON.parse(rawText) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    if (rawText.includes('=')) {
      return Object.fromEntries(new URLSearchParams(rawText).entries())
    }
    return {}
  }
}

function parseSimpleXmlTags(rawXml: string): Record<string, string> {
  const result: Record<string, string> = {}
  const tagRegex = /<([a-zA-Z0-9_-]+)>([^<]+)<\/\1>/g
  let match: RegExpExecArray | null = tagRegex.exec(rawXml)
  while (match !== null) {
    result[match[1]] = match[2].trim()
    match = tagRegex.exec(rawXml)
  }
  return result
}

async function parseMultiFormatPayload(c: Context): Promise<{ contentType: string; parsedData: unknown }> {
  const contentType = (c.req.header('content-type') || 'text/plain').toLowerCase()
  if (contentType.includes('application/json')) {
    try {
      return { contentType, parsedData: await c.req.json() }
    } catch {
      return { contentType, parsedData: null }
    }
  }
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const raw = await c.req.text()
    return { contentType, parsedData: Object.fromEntries(new URLSearchParams(raw).entries()) }
  }
  const rawText = await c.req.text()
  if (contentType.includes('xml')) {
    return { contentType, parsedData: { raw: rawText, elements: parseSimpleXmlTags(rawText) } }
  }
  return { contentType, parsedData: rawText }
}

/**
 * Creates stateful in-memory Todo and Secured Store demo routes for the portal and MCP E2E tests.
 */
export function createSimpleDemoRoutes(): Hono {
  const router = new Hono()
  const todos: TodoItem[] = createSeedTodos()
  const products: StoreProduct[] = createSeedProducts()

  // =========================================================================
  // 1. Public Todo API (/api/todos/*) - Zero Auth
  // =========================================================================
  router.get('/api/todos/ping', (c) => {
    return c.json({
      status: 'pong',
      timestamp: new Date().toISOString()
    })
  })

  router.get('/api/todos', (c) => {
    const completedParam = c.req.query('completed')
    const priority = c.req.query('priority')
    const search = (c.req.query('search') || '').trim().toLowerCase()

    const filtered = todos.filter((item) => {
      if (completedParam === 'true' && !item.completed) return false
      if (completedParam === 'false' && item.completed) return false
      if (priority && item.priority !== priority) return false
      if (search && !item.title.toLowerCase().includes(search)) return false
      return true
    })

    return c.json({ total: filtered.length, items: filtered })
  })

  router.get('/api/todos/:id', (c) => {
    const item = todos.find((t) => t.id === c.req.param('id'))
    if (!item) {
      return c.json({ error: 'NOT_FOUND', message: 'Todo not found' }, 404)
    }
    return c.json(item)
  })

  router.post('/api/todos', async (c) => {
    const body = await parseJsonOrFormBody(c)
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    if (!title) {
      return c.json({ error: 'VALIDATION_ERROR', message: 'Field "title" is required' }, 400)
    }

    const rawPriority = String(body.priority || 'medium').toLowerCase()
    const priority: TodoItem['priority'] =
      rawPriority === 'low' || rawPriority === 'high' ? rawPriority : 'medium'

    const created: TodoItem = {
      id: `todo_${crypto.randomBytes(3).toString('hex')}`,
      title,
      priority,
      completed: body.completed === true || body.completed === 'true',
      createdAt: new Date().toISOString()
    }
    todos.push(created)
    return c.json(created, 201)
  })

  router.delete('/api/todos/:id', (c) => {
    const id = c.req.param('id')
    const idx = todos.findIndex((t) => t.id === id)
    if (idx === -1) {
      return c.json({ error: 'NOT_FOUND', message: 'Todo not found' }, 404)
    }
    todos.splice(idx, 1)
    return c.json({ deleted: true, id })
  })

  // =========================================================================
  // 2. Secured Store & Input Playground API (/api/store/*)
  // =========================================================================
  router.get('/api/store/public-info', (c) => {
    return c.json({
      storeName: 'Open API Portal Demo Store',
      status: 'OPEN',
      authRequired: false,
      supportedCurrencies: ['USD', 'EUR', 'GBP']
    })
  })

  router.get('/api/store/products', requireStoreAuth, (c) => {
    const category = c.req.query('category')
    const inStockParam = c.req.query('inStock')
    const currencyHeader = (c.req.header('X-Store-Currency') || '').trim().toUpperCase() || undefined

    const filtered = products
      .filter((p) => {
        if (category && p.category !== category) return false
        if (inStockParam === 'true' && !p.inStock) return false
        if (inStockParam === 'false' && p.inStock) return false
        return true
      })
      .map((p) => (currencyHeader ? { ...p, currency: currencyHeader } : p))

    return c.json({
      total: filtered.length,
      authMethod: detectStoreAuth(c),
      items: filtered
    })
  })

  router.post('/api/store/products', requireStoreAuth, async (c) => {
    const body = await parseJsonOrFormBody(c)
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!name) {
      return c.json({ error: 'VALIDATION_ERROR', message: 'Field "name" is required' }, 400)
    }

    const rawCategory = String(body.category || 'hardware').toLowerCase()
    const category: StoreProduct['category'] =
      rawCategory === 'software' || rawCategory === 'accessories' ? rawCategory : 'hardware'

    const created: StoreProduct = {
      id: `prod_${crypto.randomBytes(3).toString('hex')}`,
      name,
      category,
      price: Number(body.price) || 29.99,
      currency: String(body.currency || 'USD').toUpperCase(),
      inStock: body.inStock !== false && body.inStock !== 'false',
      createdAt: new Date().toISOString()
    }
    products.push(created)
    return c.json(created, 201)
  })

  router.get('/api/store/products/:id', requireStoreAuth, (c) => {
    const product = products.find((p) => p.id === c.req.param('id'))
    if (!product) {
      return c.json({ error: 'NOT_FOUND', message: 'Product not found' }, 404)
    }
    return c.json(product)
  })

  router.delete('/api/store/products/:id', requireStoreAuth, (c) => {
    const id = c.req.param('id')
    const idx = products.findIndex((p) => p.id === id)
    if (idx === -1) {
      return c.json({ error: 'NOT_FOUND', message: 'Product not found' }, 404)
    }
    products.splice(idx, 1)
    return c.json({ deleted: true, id })
  })

  router.post('/api/store/upload', requireStoreAuth, async (c) => {
    let body: Record<string, unknown> = {}
    try {
      body = await c.req.parseBody()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      return c.json({ error: `Failed to parse multipart form-data: ${msg}` }, 400)
    }

    const file = body.file as File | undefined
    if (!file || typeof file !== 'object') {
      return c.json({ error: 'VALIDATION_ERROR', message: 'Missing required file field' }, 400)
    }

    return c.json(
      {
        status: 'uploaded',
        title: String(body.title || ''),
        notes: String(body.notes || ''),
        file: {
          name: file.name,
          size: file.size,
          type: file.type || 'application/octet-stream'
        },
        uploadedAt: new Date().toISOString()
      },
      201
    )
  })

  router.post('/api/store/echo', requireStoreAuth, async (c) => {
    const { contentType, parsedData } = await parseMultiFormatPayload(c)
    return c.json({
      detectedContentType: contentType,
      authMethod: detectStoreAuth(c),
      parsedData,
      receivedAt: new Date().toISOString()
    })
  })

  return router
}
