import dns from 'node:dns/promises'
import net from 'node:net'
import { SsrfBlockedError } from '../types/errors'
import { portalSettingsService } from '../services/portal-settings-service'

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:'])

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map(Number)
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const num = ipv4ToInt(ip)
  const inRange = (cidrBase: string, prefixLen: number): boolean => {
    const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0
    return (num & mask) === (ipv4ToInt(cidrBase) & mask)
  }

  return (
    inRange('0.0.0.0', 8) ||
    inRange('10.0.0.0', 8) ||
    inRange('100.64.0.0', 10) ||
    inRange('127.0.0.0', 8) ||
    inRange('169.254.0.0', 16) ||
    inRange('172.16.0.0', 12) ||
    inRange('192.0.0.0', 24) ||
    inRange('192.0.2.0', 24) ||
    inRange('192.168.0.0', 16) ||
    inRange('198.18.0.0', 15) ||
    inRange('198.51.100.0', 24) ||
    inRange('203.0.113.0', 24) ||
    inRange('224.0.0.0', 4) ||
    inRange('240.0.0.0', 4)
  )
}

function extractMappedIpv4(ip: string): string | null {
  const lower = ip.toLowerCase()
  if (!lower.startsWith('::ffff:')) return null
  const tail = lower.slice('::ffff:'.length)
  if (net.isIPv4(tail)) return tail

  const hexParts = tail.split(':')
  if (hexParts.length === 2) {
    const high = parseInt(hexParts[0], 16)
    const low = parseInt(hexParts[1], 16)
    if (!Number.isNaN(high) && !Number.isNaN(low)) {
      return `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`
    }
  }
  return null
}

/**
 * Returns true if an IPv4 or IPv6 address belongs to a loopback, private, link-local, or reserved range.
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().replace(/^\[|\]$/g, '').split('%')[0]
  if (net.isIPv4(normalized)) {
    return isPrivateOrReservedIpv4(normalized)
  }

  if (net.isIPv6(normalized)) {
    const mappedIpv4 = extractMappedIpv4(normalized)
    if (mappedIpv4) {
      return isPrivateOrReservedIpv4(mappedIpv4)
    }

    const lower = normalized.toLowerCase()
    if (lower === '::' || lower === '::1') return true
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true // fc00::/7
    if (/^fe[89ab][0-9a-f]?:/i.test(lower)) return true // fe80::/10
    if (lower.startsWith('ff')) return true // ff00::/8 multicast
    if (lower.startsWith('2001:db8:')) return true // documentation
    return false
  }

  return true
}

/**
 * Validates that a proxy target URL uses HTTP(S) and does not resolve to private, loopback, or metadata IPs
 * unless enabled by an Admin in Settings -> Security -> Proxy & SSRF Policy.
 */
export async function validateProxyTargetUrl(rawUrl: string): Promise<URL> {
  let urlObj: URL
  try {
    urlObj = new URL(rawUrl)
  } catch {
    throw new SsrfBlockedError('Invalid target URL.')
  }

  if (!ALLOWED_PROTOCOLS.has(urlObj.protocol)) {
    throw new SsrfBlockedError(`Protocol "${urlObj.protocol}" is not allowed. Only HTTP and HTTPS are supported.`)
  }

  if (portalSettingsService.isPrivateProxyTargetsAllowed()) {
    return urlObj
  }

  const hostnameOnly = urlObj.hostname.replace(/^\[|\]$/g, '').toLowerCase()

  if (net.isIP(hostnameOnly)) {
    if (isPrivateOrReservedIp(hostnameOnly)) {
      throw new SsrfBlockedError(
        `Access to private or loopback IP "${hostnameOnly}" is disabled. An Admin can enable local targets in Settings → Security → Proxy & SSRF Policy.`
      )
    }
    return urlObj
  }

  let resolved: Array<{ address: string }>
  try {
    resolved = await dns.lookup(hostnameOnly, { all: true })
  } catch {
    throw new SsrfBlockedError(`Could not resolve hostname "${hostnameOnly}".`)
  }

  if (!resolved || resolved.length === 0) {
    throw new SsrfBlockedError(`Hostname "${hostnameOnly}" did not resolve to any IP address.`)
  }

  for (const record of resolved) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new SsrfBlockedError(
        `Hostname "${hostnameOnly}" resolved to a private or reserved IP (${record.address}). An Admin can enable local targets in Settings → Security → Proxy & SSRF Policy.`
      )
    }
  }

  return urlObj
}
