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
    const parsedUp = parseInt(params.get('upmbps') || '100', 10)
    const parsedDown = parseInt(params.get('downmbps') || '250', 10)
    const upMbps = Number.isFinite(parsedUp) && parsedUp > 0 ? parsedUp : 100
    const downMbps = Number.isFinite(parsedDown) && parsedDown > 0 ? parsedDown : 250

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
      up_mbps: upMbps,
      down_mbps: downMbps,
      password: credential,
      domain_resolver: { server: 'dns-direct', strategy: 'ipv4_only' },
      tls: tlsObj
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
