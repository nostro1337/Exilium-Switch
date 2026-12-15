import { DEFAULT_UTLS_FINGERPRINT } from './routing-rules'

export interface ParsedProxyUri {
  baseName: string
  server: string
  port: number
  outbound: Record<string, unknown>
}

/**
 * Safe URI decoding that preserves raw '%' sequences instead of throwing URIError
 */
export function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    // Decode only valid %XX sequences and leave lone '%' intact
    return value.replace(/%[0-9A-Fa-f]{2}/g, (match) => {
      try {
        return decodeURIComponent(match)
      } catch {
        return match
      }
    })
  }
}

/**
 * Parse Hysteria 2 port hopping specification (`mport` / `ports` query param)
 * into sing-box 1.14 `server_ports` range strings (`"start:end"`).
 * Accepts comma-separated ranges (`20000-50000`, `20000:50000`) or single ports (`8443` -> `"8443:8443"`).
 */
export function parseHysteria2PortRanges(raw: string | null | undefined): string[] {
  if (!raw || typeof raw !== 'string') return []
  const ranges: string[] = []
  const seen = new Set<string>()

  for (const part of raw.split(',')) {
    const token = part.trim()
    if (!token) continue

    const rangeMatch = token.match(/^(\d{1,5})[-:](\d{1,5})$/)
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10)
      const end = parseInt(rangeMatch[2], 10)
      if (start >= 1 && start <= 65535 && end >= start && end <= 65535) {
        const formatted = `${start}:${end}`
        if (!seen.has(formatted)) {
          seen.add(formatted)
          ranges.push(formatted)
        }
      }
      continue
    }

    const singleMatch = token.match(/^(\d{1,5})$/)
    if (singleMatch) {
      const single = parseInt(singleMatch[1], 10)
      if (single >= 1 && single <= 65535) {
        const formatted = `${single}:${single}`
        if (!seen.has(formatted)) {
          seen.add(formatted)
          ranges.push(formatted)
        }
      }
    }
  }

  return ranges
}

export function parseHopInterval(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '30s'
  const trimmed = raw.trim().toLowerCase()
  const match = trimmed.match(/^(\d+)(s|m|h)?$/)
  if (!match) return '30s'
  const value = parseInt(match[1], 10)
  if (!Number.isFinite(value) || value <= 0) return '30s'
  const unit = match[2] || 's'
  const totalSeconds = unit === 'h' ? value * 3600 : unit === 'm' ? value * 60 : value
  // sing-box 1.14+ fails at runtime ("hop interval must be at least 5 seconds") if < 5s
  if (totalSeconds < 5) return '5s'
  return `${value}${unit}`
}

function parsePositiveMbps(raw: string | null | undefined): number | undefined {
  if (!raw || typeof raw !== 'string') return undefined
  const match = raw.trim().match(/^(\d+)(?:\s*mbps)?$/i)
  if (!match) return undefined
  const value = parseInt(match[1], 10)
  if (!Number.isFinite(value) || value <= 0) return undefined
  return value
}

export function parseProxyUri(rawUrl: string): ParsedProxyUri {
  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    throw new Error('Некорректный формат ссылки')
  }

  const isHysteria2 = parsed.protocol === 'hysteria2:' || parsed.protocol === 'hy2:'
  if (parsed.protocol !== 'vless:' && !isHysteria2) {
    throw new Error('Ссылка должна начинаться с vless:// или hysteria2://')
  }

  const credential = safeDecodeURIComponent(parsed.username || '')
  if (!credential) {
    throw new Error(isHysteria2 ? 'В ссылке отсутствует пароль Hysteria 2' : 'В ссылке отсутствует UUID пользователя')
  }

  const rawHost = parsed.hostname
  const server = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost
  if (!server) {
    throw new Error('В ссылке отсутствует адрес сервера')
  }

  const port = parsed.port ? parseInt(parsed.port, 10) : 443
  if (!Number.isFinite(port) || port < 1 || port > 65535) {
    throw new Error('Некорректный порт сервера')
  }

  const rawName = parsed.hash ? safeDecodeURIComponent(parsed.hash.replace(/^#/, '')) : `${server}:${port}`
  const baseName = rawName.trim() || `${server}:${port}`

  const params = parsed.searchParams
  let outbound: Record<string, unknown>

  if (isHysteria2) {
    const sni = params.get('sni') || server
    const insecure = params.get('insecure') === '1' || params.get('insecure') === 'true'
    const obfsType = params.get('obfs') || ''
    const obfsPassword = params.get('obfs-password') || ''
    const parsedUp = parsePositiveMbps(params.get('upmbps') ?? params.get('up_mbps') ?? params.get('up'))
    const parsedDown = parsePositiveMbps(params.get('downmbps') ?? params.get('down_mbps') ?? params.get('down'))
    const serverPorts = parseHysteria2PortRanges(params.get('mport') || params.get('ports'))
    const hopInterval = parseHopInterval(
      params.get('hop_interval') || params.get('hop-interval') || params.get('hopInterval')
    )

    const tlsObj: Record<string, unknown> = {
      enabled: true,
      server_name: sni
    }
    if (insecure) {
      tlsObj.insecure = true
    }

    outbound = {
      type: 'hysteria2',
      tag: 'proxy-out',
      server,
      server_port: port,
      password: credential,
      domain_resolver: { server: 'dns-direct', strategy: 'ipv4_only' },
      tls: tlsObj
    }

    // Only emit explicit Brutal bandwidth caps when valid positive values are specified in URI;
    // omitting them allows sing-box 1.14+ to use pure adaptive BBR symmetric with the server.
    if (parsedUp !== undefined) {
      outbound.up_mbps = parsedUp
    }
    if (parsedDown !== undefined) {
      outbound.down_mbps = parsedDown
    }

    if (serverPorts.length > 0) {
      outbound.server_ports = serverPorts
      outbound.hop_interval = hopInterval
    }

    if (obfsType === 'salamander' && obfsPassword) {
      outbound.obfs = {
        type: 'salamander',
        password: obfsPassword
      }
    }
  } else {
    const type = (params.get('type') || 'tcp').toLowerCase()
    const security = (params.get('security') || 'reality').toLowerCase()
    const flow = params.get('flow') || (security === 'reality' && type === 'tcp' ? 'xtls-rprx-vision' : '')
    const pbk = params.get('pbk') || ''
    const sid = params.get('sid') || ''
    const rawSni = params.get('sni')
    const sni = rawSni || server
    const rawFp = (params.get('fp') || '').trim().toLowerCase()
    // Normalize chrome -> firefox: sing-box 1.14 uTLS chrome ClientHello is silently dropped by RU TSPU on foreign VPS TCP:443
    const fp = (!rawFp || rawFp === 'chrome') ? DEFAULT_UTLS_FINGERPRINT : rawFp
    const wsPath = params.get('path') || '/office-ws'
    const hostHeader = (params.get('host') || '').trim()
    const serviceName = (params.get('serviceName') || params.get('service_name') || '').trim()

    if (security !== 'reality' && security !== 'tls' && security !== 'none') {
      throw new Error(`Тип безопасности "${security}" не поддерживается (требуется Reality или TLS)`)
    }

    outbound = {
      type: 'vless',
      tag: 'proxy-out',
      server,
      server_port: port,
      uuid: credential,
      domain_resolver: { server: 'dns-direct', strategy: 'ipv4_only' },
      tcp_fast_open: false,
      tcp_keep_alive: '30s',
      tcp_keep_alive_interval: '10s',
      connect_timeout: '8s'
    }

    if (flow) {
      outbound.flow = flow
    }

    if (type === 'ws') {
      const wsTransport: Record<string, unknown> = {
        type: 'ws',
        path: wsPath
      }
      if (hostHeader) {
        wsTransport.headers = { Host: hostHeader }
      }
      outbound.transport = wsTransport
    } else if (type === 'grpc') {
      outbound.transport = {
        type: 'grpc',
        service_name: serviceName || 'grpc'
      }
    } else if (type === 'httpupgrade') {
      const httpUpgradeTransport: Record<string, unknown> = {
        type: 'httpupgrade',
        path: params.get('path') || '/'
      }
      if (hostHeader) {
        httpUpgradeTransport.host = hostHeader
      }
      outbound.transport = httpUpgradeTransport
    }

    if (security === 'reality') {
      outbound.tls = {
        enabled: true,
        server_name: sni,
        utls: { enabled: true, fingerprint: fp },
        reality: { enabled: true, public_key: pbk, short_id: sid }
      }
    } else if (security === 'tls') {
      const insecure = params.get('insecure') === '1' || params.get('insecure') === 'true'
      const tlsObj: Record<string, unknown> = {
        enabled: true,
        server_name: sni,
        utls: { enabled: true, fingerprint: fp }
      }
      if (insecure) {
        tlsObj.insecure = true
      }
      outbound.tls = tlsObj
    }
  }

  return { baseName, server, port, outbound }
}
