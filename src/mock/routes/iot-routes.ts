import crypto from 'node:crypto'
import { Context, Hono, Next } from 'hono'

function hasValidBasicAuth(authHeader: string): boolean {
  if (!authHeader.toLowerCase().startsWith('basic ')) return false
  const b64 = authHeader.slice(6).trim()
  if (!b64) return false

  try {
    const decoded = Buffer.from(b64, 'base64').toString('utf8')
    const colonIdx = decoded.indexOf(':')
    if (colonIdx === -1) return decoded.trim().length > 0
    const user = decoded.slice(0, colonIdx).trim()
    const pass = decoded.slice(colonIdx + 1).trim()
    return user.length > 0 || pass.length > 0
  } catch {
    return false
  }
}

async function requireIotAuth(c: Context, next: Next) {
  const deviceToken = (c.req.header('X-Device-Token') || c.req.header('x-device-token') || '').trim()
  const authHeader = (c.req.header('Authorization') || c.req.header('authorization') || '').trim()

  if (!deviceToken && !hasValidBasicAuth(authHeader)) {
    return c.json(
      {
        error: 'UNAUTHORIZED',
        message: "Invalid or missing device credentials. Provide 'Authorization: Basic <credentials>' or 'X-Device-Token: <token>' header."
      },
      401
    )
  }

  return next()
}

export function createIotRoutes(): Hono {
  const router = new Hono()

  // 1. POST /api/v1/iot/telemetry
  router.post('/api/v1/iot/telemetry', requireIotAuth, async (c) => {
    let body: Record<string, unknown> = {}
    try {
      body = await c.req.json()
    } catch {
      body = {}
    }

    return c.json(
      {
        status: 'QUEUED',
        receivedRecords: 1,
        batchId: `bth_iot_${crypto.randomBytes(3).toString('hex')}`,
        serverTimestamp: new Date().toISOString()
      },
      202
    )
  })

  // 2. GET /api/v1/iot/devices
  router.get('/api/v1/iot/devices', requireIotAuth, (c) => {
    const zone = c.req.query('zone') || 'Zone-North-Plant'
    const status = c.req.query('status') || 'online'

    return c.json({
      count: 2,
      devices: [
        {
          id: 'dev_edge_8012',
          model: 'PulseNode-TX500',
          zone,
          firmwareVersion: 'v3.4.1-rc2',
          status,
          lastHeartbeat: new Date().toISOString()
        },
        {
          id: 'dev_edge_8015',
          model: 'PulseNode-TX500',
          zone,
          firmwareVersion: 'v3.4.0',
          status,
          lastHeartbeat: new Date(Date.now() - 60000).toISOString()
        }
      ]
    })
  })

  // 3. GET /api/v1/iot/devices/:deviceId/shadow
  router.get('/api/v1/iot/devices/:deviceId/shadow', requireIotAuth, (c) => {
    const deviceId = c.req.param('deviceId')
    return c.json({
      deviceId,
      version: 142,
      state: {
        desired: {
          samplingRateSeconds: 5,
          logLevel: 'WARN',
          telemetryEnabled: true
        },
        reported: {
          samplingRateSeconds: 5,
          logLevel: 'WARN',
          telemetryEnabled: true,
          batteryHealth: 'EXCELLENT'
        }
      },
      lastSyncedAt: new Date().toISOString()
    })
  })

  // 4. POST /api/v1/iot/devices/:deviceId/commands
  router.post('/api/v1/iot/devices/:deviceId/commands', requireIotAuth, async (c) => {
    const deviceId = c.req.param('deviceId')
    let body: Record<string, unknown> = {}
    try {
      body = await c.req.json()
    } catch {
      body = {}
    }

    return c.json({
      commandId: `cmd_act_${crypto.randomBytes(3).toString('hex')}`,
      deviceId,
      command: body.command || 'calibrate_sensors',
      status: 'ACKNOWLEDGED',
      dispatchedAt: new Date().toISOString()
    })
  })

  return router
}
