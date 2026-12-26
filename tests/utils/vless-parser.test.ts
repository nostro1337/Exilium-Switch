import { describe, it, expect } from 'vitest'
import {
  convertVlessToSingBoxConfig,
  patchConfigWithTorrentRouting,
  migrateLegacyConfig,
  parseHopInterval,
  RUSSIAN_AND_CIS_DOMAINS,
  DISCORD_DOMAINS,
  STREAMING_AND_AI_DOMAINS,
  TORRENT_TRACKER_DOMAINS,
  TORRENT_PROCESSES
} from '../../electron/utils/vless-parser'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

describe('VLESS Parser & Config Generator Engine', () => {
  const sampleVlessReality = 'vless://b831381d-6324-4d53-ad4f-8cda48b30811@203.0.113.10:443?type=tcp&security=reality&pbk=7bF_79R5O5jZ6y9mX3q1_ABCDEF1234567890abcdef&fp=chrome&sni=dl.google.com&sid=a1b2c3d4&flow=xtls-rprx-vision#NL-Amsterdam-Fast'

  it('should parse valid VLESS Reality link correctly', () => {
    const { config, name } = convertVlessToSingBoxConfig(sampleVlessReality, 'home')

    expect(name).toBe('NL-Amsterdam-Fast')
    expect(config).toBeDefined()
    expect(config.log).toEqual({ level: 'warn', timestamp: true })

    const outbounds = config.outbounds as Record<string, unknown>[]
    expect(outbounds).toHaveLength(2)

    const proxyOut = outbounds[0]
    expect(proxyOut.type).toBe('vless')
    expect(proxyOut.server).toBe('203.0.113.10')
    expect(proxyOut.server_port).toBe(443)
    expect(proxyOut.uuid).toBe('b831381d-6324-4d53-ad4f-8cda48b30811')
    expect(proxyOut.flow).toBe('xtls-rprx-vision')
    expect(proxyOut.tcp_fast_open).toBe(false)
    expect(proxyOut.tcp_keep_alive).toBe('30s')
    expect(proxyOut.tcp_keep_alive_interval).toBe('10s')
    expect(proxyOut.connect_timeout).toBe('8s')

    const tls = proxyOut.tls as Record<string, unknown>
    expect(tls.enabled).toBe(true)
    expect(tls.server_name).toBe('dl.google.com')

    const reality = tls.reality as Record<string, unknown>
    expect(reality.enabled).toBe(true)
    expect(reality.public_key).toBe('7bF_79R5O5jZ6y9mX3q1_ABCDEF1234567890abcdef')
    expect(reality.short_id).toBe('a1b2c3d4')

    // chrome uTLS fingerprint is automatically normalized to firefox for RU TSPU stability
    const utls = tls.utls as Record<string, unknown>
    expect(utls.enabled).toBe(true)
    expect(utls.fingerprint).toBe('firefox')

    // Verify Real-IP Split DNS (no FakeIP on Windows), QUIC rejected for TCP VLESS, and Telegram CIDRs placed before RU direct
    const dns = config.dns as Record<string, unknown>
    const dnsServers = dns.servers as Record<string, unknown>[]
    expect(dnsServers.some(s => s.type === 'fakeip')).toBe(false)
    const route = config.route as Record<string, unknown>
    const routeRules = route.rules as Record<string, unknown>[]
    expect(routeRules.some(r => r.action === 'sniff')).toBe(true)
    expect(routeRules.some(r => r.protocol === 'dns' && r.action === 'hijack-dns')).toBe(true)
    expect(routeRules.some(r => Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('172.19.0.2/32') && r.action === 'reject')).toBe(true)
    expect(routeRules.some(r => r.port === 53 && r.action === 'hijack-dns')).toBe(false)
    expect(routeRules.some(r => r.protocol === 'quic' && r.action === 'reject')).toBe(true)
    const directServerIdx = routeRules.findIndex(r => Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('203.0.113.10/32') && r.outbound === 'direct')
    const quicRejectIdx = routeRules.findIndex(r => r.protocol === 'quic' && r.action === 'reject')
    expect(directServerIdx).toBeGreaterThan(-1)
    expect(quicRejectIdx).toBeGreaterThan(-1)
    expect(directServerIdx).toBeLessThan(quicRejectIdx)
    const inbounds = config.inbounds as Record<string, unknown>[]
    expect(inbounds[0].dns_address).toEqual(['172.19.0.2'])
    const tgIdx = routeRules.findIndex(r => Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('149.154.160.0/20') && r.outbound === 'proxy-out')
    const ruIdx = routeRules.findIndex(r => Array.isArray(r.domain_suffix) && (r.domain_suffix as string[]).includes('ru') && r.outbound === 'direct')
    expect(tgIdx).toBeGreaterThan(-1)
    expect(ruIdx).toBeGreaterThan(-1)
    expect(tgIdx).toBeLessThan(ruIdx)
  })

  it('should parse hysteria2:// link cleanly with inner QUIC reject and validate with sing-box', () => {
    const hy2Link = 'hysteria2://SecretPass123@203.0.113.10:443?sni=203.0.113.10&obfs=salamander&obfs-password=ObfsKey99&upmbps=100&downmbps=250#NL-Hysteria2'
    const { config, name } = convertVlessToSingBoxConfig(hy2Link, 'home')

    expect(name).toBe('NL-Hysteria2')
    const outbounds = config.outbounds as Record<string, unknown>[]
    const proxyOut = outbounds[0]
    expect(proxyOut.type).toBe('hysteria2')
    expect(proxyOut.server).toBe('203.0.113.10')
    expect(proxyOut.server_port).toBe(443)
    expect(proxyOut.password).toBe('SecretPass123')
    expect(proxyOut.up_mbps).toBe(100)
    expect(proxyOut.down_mbps).toBe(250)
    expect(proxyOut.obfs).toEqual({ type: 'salamander', password: 'ObfsKey99' })

    const route = config.route as Record<string, unknown>
    const routeRules = route.rules as Record<string, unknown>[]
    expect(routeRules.some(r => r.action === 'sniff')).toBe(true)
    expect(routeRules.some(r => r.protocol === 'dns' && r.action === 'hijack-dns')).toBe(true)
    expect(routeRules.some(r => Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('172.19.0.2/32') && r.action === 'reject')).toBe(true)
    expect(routeRules.some(r => r.port === 53 && r.action === 'hijack-dns')).toBe(false)
    expect(routeRules.some(r => r.protocol === 'quic' && r.action === 'reject')).toBe(true)
    const directServerIdx = routeRules.findIndex(r => Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('203.0.113.10/32') && r.outbound === 'direct')
    const quicRejectIdx = routeRules.findIndex(r => r.protocol === 'quic' && r.action === 'reject')
    expect(directServerIdx).toBeGreaterThan(-1)
    expect(quicRejectIdx).toBeGreaterThan(-1)
    expect(directServerIdx).toBeLessThan(quicRejectIdx)
    const inbounds = config.inbounds as Record<string, unknown>[]
    expect(inbounds[0].dns_address).toEqual(['172.19.0.2'])

    const exePath = path.resolve(process.cwd(), 'sing-box/sing-box.exe')
    if (fs.existsSync(exePath)) {
      const tmpPath = path.join(os.tmpdir(), `singbox-hy2-${Date.now()}.json`)
      try {
        fs.writeFileSync(tmpPath, JSON.stringify(config, null, 2), 'utf-8')
        expect(() => {
          execFileSync(exePath, ['check', '-c', tmpPath], { stdio: 'pipe' })
        }).not.toThrow()
      } finally {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
      }
    }
  })

  it('should generate Office Mode config with corporate DNS & split tunneling', () => {
    const { config, name } = convertVlessToSingBoxConfig(sampleVlessReality, 'office', {
      corpDnsServers: ['10.10.0.10', '10.10.0.11'],
      corpDomainSuffixes: ['corp.local', 'local'],
      corpCidrs: ['10.10.0.0/24']
    })

    expect(name).toBe('NL-Amsterdam-Fast')

    const dns = config.dns as Record<string, unknown>
    expect(dns.final).toBe('dns-remote')

    const dnsServers = dns.servers as Record<string, unknown>[]
    expect(dnsServers.some(s => s.tag === 'dns-corp-primary' && s.server === '10.10.0.10')).toBe(true)
    expect(dnsServers.some(s => s.tag === 'dns-corp-backup-1' && s.server === '10.10.0.11')).toBe(true)
    const dnsRules = dns.rules as Record<string, unknown>[]
    expect(dnsRules.some(r => Array.isArray(r.domain_suffix) && r.domain_suffix.includes('corp.local') && r.server === 'dns-corp-primary')).toBe(true)
    expect(dnsRules.some(r => Array.isArray(r.domain_suffix) && r.domain_suffix.includes('ru') && r.server === 'dns-direct')).toBe(true)

    const route = config.route as Record<string, unknown>
    const rules = route.rules as Record<string, unknown>[]

    // Verify corporate domain and subnet route rules
    const corpRule = rules.find(r => Array.isArray(r.domain_suffix) && r.domain_suffix.includes('corp.local'))
    expect(corpRule).toBeDefined()
    expect(corpRule?.outbound).toBe('direct')

    // Also verify default Office Mode without explicit options uses local OS resolver and passes sing-box check
    const { config: defaultOffice } = convertVlessToSingBoxConfig(sampleVlessReality, 'office')
    const defaultDnsServers = (defaultOffice.dns as Record<string, unknown>).servers as Record<string, unknown>[]
    expect(defaultDnsServers.some(s => s.tag === 'dns-corp-local' && s.type === 'local')).toBe(true)

    const exePath = path.resolve(process.cwd(), 'sing-box/sing-box.exe')
    if (fs.existsSync(exePath)) {
      const tmpPath = path.join(os.tmpdir(), `singbox-office-${Date.now()}.json`)
      try {
        fs.writeFileSync(tmpPath, JSON.stringify(defaultOffice, null, 2), 'utf-8')
        expect(() => {
          execFileSync(exePath, ['check', '-c', tmpPath], { stdio: 'pipe' })
        }).not.toThrow()
      } finally {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
      }
    }
  })

  it('should support raw % characters in profile fragment without throwing URIError', () => {
    const percentLink = 'vless://b831381d-6324-4d53-ad4f-8cda48b30811@example.com:443?type=tcp&security=reality&pbk=7bF_79R5O5jZ6y9mX3q1_ABCDEF1234567890abcdef&sni=github.com&sid=a1b2#Speed_100%_Fast%20NL'
    const { config, name } = convertVlessToSingBoxConfig(percentLink, 'home')
    expect(name).toBe('Speed_100%_Fast NL')
    const outbounds = config.outbounds as Record<string, unknown>[]
    expect(outbounds[0].domain_strategy).toBeUndefined()
    expect(outbounds[0].domain_resolver).toEqual({ server: 'dns-direct', strategy: 'ipv4_only' })
  })

  it('should support WS with Host header, gRPC, and HTTPUpgrade transports and pass sing-box check', () => {
    const wsHostLink = 'vless://b831381d-6324-4d53-ad4f-8cda48b30811@myvpn.domain.com:2096?type=ws&security=tls&path=%2Foffice-ws&host=cdn.domain.com&sni=myvpn.domain.com#Office-TLS-WS'
    const { config: wsCfg, name: wsName } = convertVlessToSingBoxConfig(wsHostLink, 'office')
    expect(wsName).toBe('Office-TLS-WS')
    const wsOut = (wsCfg.outbounds as Record<string, unknown>[])[0]
    expect(wsOut.transport).toEqual({
      type: 'ws',
      path: '/office-ws',
      headers: { Host: 'cdn.domain.com' }
    })

    const grpcLink = 'vless://b831381d-6324-4d53-ad4f-8cda48b30811@grpc.example.com:443?type=grpc&security=tls&serviceName=my-grpc-svc&sni=grpc.example.com#GRPC-Node'
    const { config: grpcCfg } = convertVlessToSingBoxConfig(grpcLink, 'home')
    const grpcOut = (grpcCfg.outbounds as Record<string, unknown>[])[0]
    expect(grpcOut.transport).toEqual({ type: 'grpc', service_name: 'my-grpc-svc' })

    const huLink = 'vless://b831381d-6324-4d53-ad4f-8cda48b30811@hu.example.com:443?type=httpupgrade&security=tls&path=%2Fupgrade&host=edge.example.com&sni=hu.example.com#HU-Node'
    const { config: huCfg } = convertVlessToSingBoxConfig(huLink, 'home')
    const huOut = (huCfg.outbounds as Record<string, unknown>[])[0]
    expect(huOut.transport).toEqual({ type: 'httpupgrade', path: '/upgrade', host: 'edge.example.com' })

    // Validate all 3 configs (with domain-name servers and no deprecated domain_strategy) against real sing-box 1.14.4
    const exePath = path.resolve(process.cwd(), 'sing-box/sing-box.exe')
    if (fs.existsSync(exePath)) {
      for (const [label, cfg] of [['ws', wsCfg], ['grpc', grpcCfg], ['hu', huCfg]] as const) {
        const tmpPath = path.join(os.tmpdir(), `singbox-${label}-${Date.now()}.json`)
        try {
          fs.writeFileSync(tmpPath, JSON.stringify(cfg, null, 2), 'utf-8')
          expect(() => execFileSync(exePath, ['check', '-c', tmpPath], { stdio: 'pipe' })).not.toThrow()
        } finally {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
        }
      }
    }
  })

  it('should not contain duplicate googlevideo.com in STREAMING_AND_AI_DOMAINS', () => {
    const count = STREAMING_AND_AI_DOMAINS.filter(d => d === 'googlevideo.com').length
    expect(count).toBe(1)
  })

  it('should preserve custom third-party JSON configs without injecting dangling proxy-out or dns-remote tags', () => {
    const customConfig: Record<string, unknown> = {
      log: { level: 'warn' },
      dns: {
        servers: [{ tag: 'my-custom-dns', type: 'udp', server: '1.1.1.1', server_port: 53 }],
        rules: [],
        final: 'my-custom-dns'
      },
      outbounds: [
        { type: 'vless', tag: 'my-custom-proxy', server: 'custom.example.com', server_port: 443, uuid: '11111111-1111-1111-1111-111111111111' },
        { type: 'direct', tag: 'my-direct' }
      ],
      route: {
        default_domain_resolver: 'my-custom-dns',
        rules: [{ action: 'sniff' }],
        final: 'my-custom-proxy'
      }
    }

    migrateLegacyConfig(customConfig)
    const dnsRules = (customConfig.dns as any).rules as Record<string, unknown>[]
    const routeRules = (customConfig.route as any).rules as Record<string, unknown>[]
    expect(dnsRules.some(r => r.server === 'dns-remote')).toBe(false)
    expect(routeRules.some(r => r.outbound === 'proxy-out')).toBe(false)
    expect((customConfig.route as any).default_domain_resolver).toBe('my-custom-dns')
  })

  it('should support TLS security mode with WebSocket transport', () => {
    const wsTlsLink = 'vless://uuid-1234@myvpn.domain.com:2096?type=ws&security=tls&path=%2Foffice-ws&sni=myvpn.domain.com#Office-TLS-WS'
    const { config, name } = convertVlessToSingBoxConfig(wsTlsLink, 'office')

    expect(name).toBe('Office-TLS-WS')
    const outbounds = config.outbounds as Record<string, unknown>[]
    const proxyOut = outbounds[0]

    expect(proxyOut.type).toBe('vless')
    const transport = proxyOut.transport as Record<string, unknown>
    expect(transport.type).toBe('ws')
    expect(transport.path).toBe('/office-ws')

    const tls = proxyOut.tls as Record<string, unknown>
    expect(tls.enabled).toBe(true)
    expect(tls.server_name).toBe('myvpn.domain.com')
    expect(tls.utls).toEqual({ enabled: true, fingerprint: 'firefox' })
  })

  it('should reject malformed or non-vless URLs', () => {
    expect(() => convertVlessToSingBoxConfig('https://google.com')).toThrowError('Ссылка должна начинаться с vless://')
    expect(() => convertVlessToSingBoxConfig('vless://@server.com:443')).toThrowError('В ссылке отсутствует UUID')
    expect(() => convertVlessToSingBoxConfig('not-a-valid-url')).toThrowError('Некорректный формат ссылки')
  })

  it('should reject unsupported security types', () => {
    const invalidSecurity = 'vless://uuid-123@server.com:443?security=shadowsocks'
    expect(() => convertVlessToSingBoxConfig(invalidSecurity)).toThrowError('не поддерживается')
  })

  it('should generate tun inbound with strict_route enabled for zero leak', () => {
    const { config } = convertVlessToSingBoxConfig(sampleVlessReality, 'home')
    const inbounds = config.inbounds as Record<string, unknown>[]
    expect(inbounds).toBeDefined()
    expect(inbounds[0].strict_route).toBe(true)
    expect(inbounds[0].auto_route).toBe(true)
  })

  it('should contain comprehensive Russian/CIS domain list and Discord list', () => {
    expect(RUSSIAN_AND_CIS_DOMAINS).toContain('ru')
    expect(RUSSIAN_AND_CIS_DOMAINS).toContain('yandex.ru')
    expect(RUSSIAN_AND_CIS_DOMAINS).toContain('sberbank.ru')
    expect(RUSSIAN_AND_CIS_DOMAINS).toContain('gosuslugi.ru')
    expect(DISCORD_DOMAINS).toContain('discord.com')
    expect(DISCORD_DOMAINS).toContain('discord.gg')
    expect(STREAMING_AND_AI_DOMAINS).toContain('youtube.com')
    expect(STREAMING_AND_AI_DOMAINS).toContain('generativelanguage.googleapis.com')
    expect(STREAMING_AND_AI_DOMAINS).toContain('google.com')
    expect(STREAMING_AND_AI_DOMAINS).toContain('accounts.google.com')
    expect(STREAMING_AND_AI_DOMAINS).toContain('1e100.net')
  })

  it('should enable find_process in route block for process-based routing', () => {
    const { config } = convertVlessToSingBoxConfig(sampleVlessReality, 'home')
    const route = config.route as Record<string, unknown>
    expect(route).toBeDefined()
    expect(route.find_process).toBe(true)
  })

  it('should enable reverse_mapping in dns block to restore tracker domains from resolved IPs', () => {
    const { config } = convertVlessToSingBoxConfig(sampleVlessReality, 'home')
    const dns = config.dns as Record<string, unknown>
    expect(dns).toBeDefined()
    expect(dns.reverse_mapping).toBe(true)
  })

  it('should define comprehensive TORRENT_TRACKER_DOMAINS and TORRENT_PROCESSES', () => {
    // Trackers - Rutracker, NNM-Club, Rutor, Pornolab & popular mirrors
    expect(TORRENT_TRACKER_DOMAINS).toContain('rutracker.org')
    expect(TORRENT_TRACKER_DOMAINS).toContain('rutracker.nl')
    expect(TORRENT_TRACKER_DOMAINS).toContain('t-ru.org')
    expect(TORRENT_TRACKER_DOMAINS).toContain('nnmclub.to')
    expect(TORRENT_TRACKER_DOMAINS).toContain('nnmclub.ru')
    expect(TORRENT_TRACKER_DOMAINS).toContain('nnm-club.ru')
    expect(TORRENT_TRACKER_DOMAINS).toContain('rutor.info')
    expect(TORRENT_TRACKER_DOMAINS).toContain('rutor.is')
    expect(TORRENT_TRACKER_DOMAINS).toContain('pornolab.net')
    expect(TORRENT_TRACKER_DOMAINS).toContain('pornolab.cc')
    expect(TORRENT_TRACKER_DOMAINS).toContain('opentrackr.org')
    expect(TORRENT_TRACKER_DOMAINS).toContain('openbittorrent.com')
    expect(TORRENT_TRACKER_DOMAINS).toContain('demonii.com')
    expect(TORRENT_TRACKER_DOMAINS).toContain('desync.com')

    // Processes - qBittorrent, uTorrent, BitTorrent, Transmission 4, Deluge, FDM, Motrix
    expect(TORRENT_PROCESSES).toContain('qbittorrent.exe')
    expect(TORRENT_PROCESSES).toContain('qBittorrent.exe')
    expect(TORRENT_PROCESSES).toContain('utorrent.exe')
    expect(TORRENT_PROCESSES).toContain('uTorrent.exe')
    expect(TORRENT_PROCESSES).toContain('bittorrent.exe')
    expect(TORRENT_PROCESSES).toContain('BitTorrent.exe')
    expect(TORRENT_PROCESSES).toContain('transmission.exe')
    expect(TORRENT_PROCESSES).toContain('Transmission.exe')
    expect(TORRENT_PROCESSES).toContain('transmission-qt.exe')
    expect(TORRENT_PROCESSES).toContain('deluge.exe')
    expect(TORRENT_PROCESSES).toContain('FreeDownloadManager.exe')
    expect(TORRENT_PROCESSES).toContain('motrix.exe')
    expect(TORRENT_PROCESSES).toContain('aria2c.exe')
  })

  it('should configure DNS rules to resolve torrent trackers via dns-remote', () => {
    const { config } = convertVlessToSingBoxConfig(sampleVlessReality, 'home')
    const dns = config.dns as Record<string, unknown>
    const rules = dns.rules as Record<string, unknown>[]

    const trackerDnsRule = rules.find(r => r.domain_suffix === TORRENT_TRACKER_DOMAINS)
    expect(trackerDnsRule).toBeDefined()
    expect(trackerDnsRule?.server).toBe('dns-remote')
  })

  it('should route multicast 224.0.0.0/4 to direct for UPnP/NAT-PMP and LSD', () => {
    const { config } = convertVlessToSingBoxConfig(sampleVlessReality, 'home')
    const route = config.route as Record<string, unknown>
    const rules = route.rules as Record<string, unknown>[]

    const multicastRule = rules.find(r => Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('224.0.0.0/4'))
    expect(multicastRule).toBeDefined()
    expect(multicastRule?.outbound).toBe('direct')
  })

  it('should route torrent trackers to proxy-out and torrent clients to direct, strictly in that order', () => {
    const { config } = convertVlessToSingBoxConfig(sampleVlessReality, 'home')
    const route = config.route as Record<string, unknown>
    const rules = route.rules as Record<string, unknown>[]

    const trackerRuleIndex = rules.findIndex(r => r.domain_suffix === TORRENT_TRACKER_DOMAINS && r.outbound === 'proxy-out')
    const torrentProcRuleIndex = rules.findIndex(r => r.process_name === TORRENT_PROCESSES && r.outbound === 'direct')

    expect(trackerRuleIndex).toBeGreaterThan(-1)
    expect(torrentProcRuleIndex).toBeGreaterThan(-1)

    // Critical invariant: Trackers rule MUST precede Torrent processes rule
    // so announcer requests go via proxy while peer transfers stay direct
    expect(trackerRuleIndex).toBeLessThan(torrentProcRuleIndex)
  })

  it('should patch legacy configurations with patchConfigWithTorrentRouting and be idempotent', () => {
    const legacyConfig: Record<string, unknown> = {
      dns: {
        servers: [{ tag: 'dns-direct', type: 'udp', server: '77.88.8.8' }],
        rules: [{ domain_suffix: ['ru'], server: 'dns-direct' }]
      },
      inbounds: [{ type: 'tun', tag: 'tun-in' }],
      outbounds: [
        { type: 'vless', tag: 'proxy-out' },
        { type: 'direct', tag: 'direct' }
      ],
      route: {
        rules: [
          { ip_is_private: true, outbound: 'direct' },
          { domain_suffix: ['ru'], outbound: 'direct' }
        ]
      }
    }

    // First patch: should modify config
    const changed1 = patchConfigWithTorrentRouting(legacyConfig)
    expect(changed1).toBe(true)

    const dns = legacyConfig.dns as Record<string, unknown>
    expect(dns.reverse_mapping).toBe(true)

    const route = legacyConfig.route as Record<string, unknown>
    expect(route.find_process).toBe(true)

    const rules = route.rules as Record<string, unknown>[]
    const trackerIdx = rules.findIndex(r => r.domain_suffix === TORRENT_TRACKER_DOMAINS && r.outbound === 'proxy-out')
    const procIdx = rules.findIndex(r => r.process_name === TORRENT_PROCESSES && r.outbound === 'direct')
    const multiIdx = rules.findIndex(r => Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('224.0.0.0/4'))

    expect(multiIdx).toBeGreaterThan(-1)
    expect(trackerIdx).toBeGreaterThan(-1)
    expect(procIdx).toBeGreaterThan(-1)
    expect(trackerIdx).toBeLessThan(procIdx)

    // Second patch: should be idempotent and return false
    const changed2 = patchConfigWithTorrentRouting(legacyConfig)
    expect(changed2).toBe(false)
  })

  it('should reorder inverted rules and update partial domain/process lists in patchConfigWithTorrentRouting', () => {
    const invertedConfig: Record<string, unknown> = {
      dns: {
        reverse_mapping: false,
        servers: [{ tag: 'dns-direct', type: 'udp', server: '77.88.8.8' }],
        rules: [
          { domain_suffix: ['rutracker.org'], server: 'dns-remote' }
        ]
      },
      inbounds: [{ type: 'tun', tag: 'tun-in' }],
      outbounds: [
        { type: 'vless', tag: 'proxy-out' },
        { type: 'direct', tag: 'direct' }
      ],
      route: {
        find_process: false,
        rules: [
          { ip_cidr: ['224.0.0.0/4'], outbound: 'direct' },
          { process_name: ['qbittorrent.exe'], outbound: 'direct' },
          { domain_suffix: ['rutracker.org'], outbound: 'proxy-out' }
        ]
      }
    }

    const changed = patchConfigWithTorrentRouting(invertedConfig)
    expect(changed).toBe(true)

    const route = invertedConfig.route as Record<string, unknown>
    const rules = route.rules as Record<string, unknown>[]
    const trackerIdx = rules.findIndex(r => r.domain_suffix === TORRENT_TRACKER_DOMAINS && r.outbound === 'proxy-out')
    const procIdx = rules.findIndex(r => r.process_name === TORRENT_PROCESSES && r.outbound === 'direct')

    expect(trackerIdx).toBeGreaterThan(-1)
    expect(procIdx).toBeGreaterThan(-1)
    expect(trackerIdx).toBeLessThan(procIdx)
  })

  it('should migrate legacy config: remove IPv6, set system stack, update reality params and maintain DNS/route rules', () => {
    const legacyRealityConfig: Record<string, unknown> = {
      dns: {
        servers: [
          { tag: 'dns-direct', type: 'udp', server: '77.88.8.8' },
          { tag: 'dns-remote', type: 'udp', server: '8.8.8.8', detour: 'proxy-out' }
        ],
        rules: [
          { domain_suffix: ['ru'], server: 'dns-direct' },
          { domain_suffix: ['discord.com', 'discord.gg'], server: 'dns-remote' }
        ]
      },
      inbounds: [
        {
          type: 'tun',
          tag: 'tun-in',
          address: ['172.19.0.1/30', 'fd00::1/126'],
          stack: 'mixed'
        }
      ],
      outbounds: [
        {
          type: 'vless',
          tag: 'proxy-out',
          server: '203.0.113.10',
          server_port: 443,
          tls: {
            enabled: true,
            server_name: 'dl.google.com',
            reality: {
              enabled: true,
              public_key: 'TEST_PUBLIC_KEY_PLACEHOLDER_000000000000000',
              short_id: 'a1b2c3d4'
            }
          }
        },
        { type: 'direct', tag: 'direct' }
      ],
      route: {
        rules: [
          { ip_is_private: true, outbound: 'direct' },
          { domain_suffix: ['ru'], outbound: 'direct' },
          { domain_suffix: ['discord.com', 'discord.gg'], outbound: 'proxy-out' }
        ]
      }
    }

    const changed1 = migrateLegacyConfig(legacyRealityConfig)
    expect(changed1).toBe(true)

    // 1. Tun inbound assertions
    const inbounds = legacyRealityConfig.inbounds as Record<string, unknown>[]
    const tun = inbounds[0]
    expect(tun.address).toEqual(['172.19.0.1/30'])
    expect(tun.stack).toBe('system')

    // 2. Reality outbound assertions
    const outbounds = legacyRealityConfig.outbounds as Record<string, unknown>[]
    const realityOut = outbounds[0]
    const tls = realityOut.tls as Record<string, unknown>
    const reality = tls.reality as Record<string, unknown>
    // Custom valid SNI (dl.google.com) is preserved; missing SNI falls back to DEFAULT_REALITY_SNI
    expect(tls.server_name).toBe('dl.google.com')
    expect(realityOut.tcp_fast_open).toBe(false)
    expect(realityOut.tcp_keep_alive).toBe('30s')
    expect(reality.short_id).toBe('a1b2c3d4')
    expect(reality.public_key).toBe('TEST_PUBLIC_KEY_PLACEHOLDER_000000000000000')

    // 3. DNS assertions (Real-IP Split DNS preserved for Discord WebRTC / RMS / 1C)
    const dns = legacyRealityConfig.dns as Record<string, unknown>
    expect(dns.reverse_mapping).toBe(true)
    const dnsServers = dns.servers as Record<string, unknown>[]
    expect(dnsServers.some(s => s.type === 'fakeip')).toBe(false)
    const dnsRules = dns.rules as Record<string, unknown>[]
    const hasStreamingDns = dnsRules.some(r => r.domain_suffix === STREAMING_AND_AI_DOMAINS && r.server === 'dns-remote')
    const hasTorrentDns = dnsRules.some(r => r.domain_suffix === TORRENT_TRACKER_DOMAINS && r.server === 'dns-remote')
    expect(hasStreamingDns).toBe(true)
    expect(hasTorrentDns).toBe(true)

    // 4. Route assertions
    const route = legacyRealityConfig.route as Record<string, unknown>
    expect(route.find_process).toBe(true)
    const routeRules = route.rules as Record<string, unknown>[]
    const hasStreamingRoute = routeRules.some(r => r.domain_suffix === STREAMING_AND_AI_DOMAINS && r.outbound === 'proxy-out')
    const hasDiscordUdp = routeRules.some(r => r.network === 'udp' && Array.isArray(r.port_range) && (r.port_range as string[]).includes('19294:19344'))
    const hasQuicReject = routeRules.some(r => r.protocol === 'quic' && r.action === 'reject')
    expect(hasStreamingRoute).toBe(true)
    expect(hasDiscordUdp).toBe(true)
    expect(hasQuicReject).toBe(true)

    // 5. Idempotency assertion
    const changed2 = migrateLegacyConfig(legacyRealityConfig)
    expect(changed2).toBe(false)
  })

  it('should set default Reality SNI when server_name is empty and enforce firefox uTLS', () => {
    const oldRealityConfig: Record<string, unknown> = {
      log: { level: 'info', timestamp: true },
      outbounds: [
        {
          type: 'vless',
          server: '203.0.113.10',
          tcp_fast_open: true,
          tls: {
            enabled: true,
            reality: {
              enabled: true,
              public_key: 'TEST_PUBLIC_KEY_PLACEHOLDER_000000000000000',
              short_id: 'a1b2c3d4'
            }
          }
        }
      ]
    }
    const changed = migrateLegacyConfig(oldRealityConfig)
    expect(changed).toBe(true)
    expect((oldRealityConfig.log as any).level).toBe('warn')
    expect((oldRealityConfig.outbounds as any[])[0].tls.server_name).toBe('www.mozilla.org')
    expect((oldRealityConfig.outbounds as any[])[0].tls.utls.fingerprint).toBe('firefox')
    expect((oldRealityConfig.outbounds as any[])[0].tcp_fast_open).toBe(false)
    expect((oldRealityConfig.outbounds as any[])[0].flow).toBe('xtls-rprx-vision')
    expect(migrateLegacyConfig(oldRealityConfig)).toBe(false)
  })

  it('should migrate chrome uTLS fingerprint to firefox on third-party Reality servers and move Telegram CIDRs above RU direct', () => {
    const thirdPartyConfig: Record<string, unknown> = {
      outbounds: [
        {
          type: 'vless',
          tag: 'proxy-out',
          server: '198.51.100.20',
          server_port: 443,
          uuid: '00000000-0000-4000-8000-000000000003',
          flow: 'xtls-rprx-vision',
          tls: {
            enabled: true,
            server_name: 'swdist.apple.com',
            utls: { enabled: true, fingerprint: 'chrome' },
            reality: { enabled: true, public_key: 'abc', short_id: '1234' }
          }
        }
      ],
      route: {
        rules: [
          { ip_is_private: true, outbound: 'direct' },
          { ip_cidr: ['224.0.0.0/4'], outbound: 'direct' },
          { domain_suffix: ['ru'], outbound: 'direct' },
          { ip_cidr: ['149.154.160.0/20', '91.108.4.0/22'], outbound: 'proxy-out' }
        ]
      }
    }

    expect(migrateLegacyConfig(thirdPartyConfig)).toBe(true)
    expect((thirdPartyConfig.outbounds as any[])[0].tls.utls.fingerprint).toBe('firefox')
    expect((thirdPartyConfig.outbounds as any[])[0].tls.server_name).toBe('swdist.apple.com')

    const rules = (thirdPartyConfig.route as any).rules as Record<string, unknown>[]
    const tgIdx = rules.findIndex(r => Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('149.154.160.0/20') && r.outbound === 'proxy-out')
    const ruIdx = rules.findIndex(r => Array.isArray(r.domain_suffix) && (r.domain_suffix as string[]).includes('ru') && r.outbound === 'direct')
    expect(tgIdx).toBeGreaterThan(-1)
    expect(tgIdx).toBeLessThan(ruIdx)
    expect(migrateLegacyConfig(thirdPartyConfig)).toBe(false)
  })

  it('should migrate legacy hysteria2 configs to reject inner QUIC, upgrade office dns.final to dns-remote, and pass sing-box check', () => {
    const legacyHy2Config: Record<string, unknown> = {
      log: { level: 'warn', timestamp: true },
      dns: {
        servers: [
          { tag: 'dns-direct', type: 'udp', server: '77.88.8.8', server_port: 53, detour: 'direct' },
          { tag: 'dns-remote', type: 'udp', server: '8.8.8.8', server_port: 53, detour: 'proxy-out' }
        ],
        rules: [
          { domain_suffix: ['ru'], server: 'dns-direct' }
        ],
        final: 'dns-remote',
        strategy: 'ipv4_only'
      },
      inbounds: [
        { type: 'tun', tag: 'tun-in', interface_name: 'singbox-tun0', address: ['172.19.0.1/30'], stack: 'system' }
      ],
      outbounds: [
        {
          type: 'hysteria2',
          tag: 'proxy-out',
          server: '203.0.113.10',
          server_port: 443,
          up_mbps: 100,
          down_mbps: 250,
          password: 'secret',
          tls: { enabled: true, server_name: '203.0.113.10' }
        },
        { type: 'direct', tag: 'direct' }
      ],
      route: {
        rules: [
          { action: 'sniff' },
          { protocol: 'dns', action: 'hijack-dns' },
          { port: 53, action: 'hijack-dns' },
          { ip_cidr: ['203.0.113.10/32'], outbound: 'direct' },
          { domain_suffix: ['ru'], outbound: 'direct' }
        ],
        final: 'proxy-out'
      }
    }

    expect(migrateLegacyConfig(legacyHy2Config)).toBe(true)
    const hy2Inbounds = (legacyHy2Config.inbounds as any[])
    expect(hy2Inbounds[0].dns_address).toEqual(['172.19.0.2'])
    const hy2Rules = (legacyHy2Config.route as any).rules as Record<string, unknown>[]
    expect(hy2Rules.some(r => r.protocol === 'quic' && r.action === 'reject')).toBe(true)
    expect(hy2Rules.some(r => r.port === 53 && r.action === 'hijack-dns')).toBe(false)
    expect(hy2Rules.some(r => r.protocol === 'dns' && r.action === 'hijack-dns')).toBe(true)
    expect(hy2Rules.some(r => Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('172.19.0.2/32') && r.action === 'reject')).toBe(true)
    expect(migrateLegacyConfig(legacyHy2Config)).toBe(false)

    const exePath = path.resolve(process.cwd(), 'sing-box/sing-box.exe')
    if (fs.existsSync(exePath)) {
      const tmpPath = path.join(os.tmpdir(), `hy2-migrated-${Date.now()}.json`)
      try {
        fs.writeFileSync(tmpPath, JSON.stringify(legacyHy2Config, null, 2), 'utf-8')
        expect(() => {
          execFileSync(exePath, ['check', '-c', tmpPath], { stdio: 'pipe' })
        }).not.toThrow()
      } finally {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
      }
    }

    const legacyOfficeConfig: Record<string, unknown> = {
      dns: {
        servers: [
          { tag: 'dns-corp-primary', type: 'udp', server: '10.10.0.10', server_port: 53, detour: 'direct' },
          { tag: 'dns-direct', type: 'udp', server: '77.88.8.8', server_port: 53, detour: 'direct' },
          { tag: 'dns-remote', type: 'udp', server: '8.8.8.8', server_port: 53, detour: 'proxy-out' }
        ],
        rules: [
          { domain_suffix: ['corp.local', 'local'], server: 'dns-corp-primary' },
          { domain_suffix: ['ru'], server: 'dns-direct' }
        ],
        final: 'dns-direct'
      },
      route: { rules: [{ domain_suffix: ['ru'], outbound: 'direct' }] }
    }

    expect(migrateLegacyConfig(legacyOfficeConfig)).toBe(true)
    expect((legacyOfficeConfig.dns as any).final).toBe('dns-remote')
    expect((legacyOfficeConfig.dns as any).rules.some((r: any) =>
      Array.isArray(r.domain_suffix) && r.domain_suffix.includes('corp.local') && r.server === 'dns-corp-primary'
    )).toBe(true)
    expect(migrateLegacyConfig(legacyOfficeConfig)).toBe(false)
  })

  it('should upgrade standalone blind port:53 hijack-dns to sniff + protocol:dns and add firefox uTLS to VLESS+WS+TLS', () => {
    const legacyWsTls: Record<string, unknown> = {
      outbounds: [
        {
          type: 'vless',
          tag: 'proxy-out',
          server: '203.0.113.10',
          server_port: 2096,
          transport: { type: 'ws', path: '/office-ws' },
          tls: { enabled: true, server_name: '203.0.113.10' }
        }
      ],
      route: {
        rules: [
          { port: 53, action: 'hijack-dns' },
          { domain_suffix: ['ru'], outbound: 'direct' }
        ]
      }
    }

    expect(migrateLegacyConfig(legacyWsTls)).toBe(true)
    const proxyOut = (legacyWsTls.outbounds as any[])[0]
    expect(proxyOut.connect_timeout).toBe('8s')
    expect(proxyOut.tls.utls).toEqual({ enabled: true, fingerprint: 'firefox' })

    const rules = (legacyWsTls.route as any).rules as Record<string, unknown>[]
    expect(rules.some(r => r.port === 53 && r.action === 'hijack-dns')).toBe(false)
    expect(rules.some(r => r.action === 'sniff')).toBe(true)
    expect(rules.some(r => r.protocol === 'dns' && r.action === 'hijack-dns')).toBe(true)
    expect(migrateLegacyConfig(legacyWsTls)).toBe(false)
  })

  it('should preserve custom user Reality public_key and short_id during migration', () => {
    const customKeyConfig: Record<string, unknown> = {
      outbounds: [
        {
          type: 'vless',
          server: '203.0.113.10',
          tls: {
            reality: {
              public_key: 'my-custom-rotated-key',
              short_id: 'abcd1234'
            }
          }
        }
      ]
    }
    const changed = migrateLegacyConfig(customKeyConfig)
    expect(changed).toBe(true)
    const tls = (customKeyConfig.outbounds as any[])[0].tls
    expect(tls.server_name).toBe('www.mozilla.org')
    expect(tls.reality.short_id).toBe('abcd1234')
    // Must not clobber user's own rotated Reality public_key
    expect(tls.reality.public_key).toBe('my-custom-rotated-key')
  })

  it('should detect when domain list has same length but different domains and update it', () => {
    const dummyDomains = ['youtube.com', ...new Array(STREAMING_AND_AI_DOMAINS.length - 1).fill('custom-stream.com')]
    const configWithSameLength: Record<string, unknown> = {
      dns: {
        servers: [{ tag: 'dns-remote', detour: 'proxy-out' }],
        rules: [
          { domain_suffix: dummyDomains, server: 'dns-remote' }
        ]
      }
    }
    const changed = migrateLegacyConfig(configWithSameLength)
    expect(changed).toBe(true)
    const streamingRule = (configWithSameLength.dns as any).rules.find((r: any) =>
      Array.isArray(r.domain_suffix) && r.domain_suffix.includes('google.com')
    )
    expect(streamingRule).toBeDefined()
    expect(streamingRule.domain_suffix).toEqual(STREAMING_AND_AI_DOMAINS)
  })

  it('should handle edge cases in migrateLegacyConfig gracefully', () => {
    // null or invalid input
    expect(migrateLegacyConfig(null as any)).toBe(false)
    expect(migrateLegacyConfig({} as any)).toBe(false)

    // tun inbound with only IPv6 address should fallback to default IPv4
    const configWithOnlyIpv6: Record<string, unknown> = {
      inbounds: [{ type: 'tun', address: ['fd00::1/126'] }]
    }
    const changed = migrateLegacyConfig(configWithOnlyIpv6)
    expect(changed).toBe(true)
    const tun = (configWithOnlyIpv6.inbounds as any[])[0]
    expect(tun.address).toEqual(['172.19.0.1/30'])
    expect(tun.stack).toBe('system')
  })

  it('should migrate and validate full legacy home profile fixture with sing-box binary', () => {
    const fullLegacyProfile = {
      log: { level: 'info', timestamp: true },
      dns: {
        servers: [
          { tag: 'dns-direct', type: 'udp', server: '77.88.8.8', server_port: 53, detour: 'direct' },
          { tag: 'dns-remote', type: 'udp', server: '8.8.8.8', server_port: 53, detour: 'proxy-out' }
        ],
        rules: [
          { domain_suffix: ['ru'], server: 'dns-direct' }
        ],
        final: 'dns-remote',
        strategy: 'ipv4_only'
      },
      inbounds: [
        {
          type: 'tun',
          tag: 'tun-in',
          interface_name: 'singbox-tun0',
          address: ['172.19.0.1/30', 'fd00::1/126'],
          stack: 'mixed',
          auto_route: true,
          strict_route: true
        }
      ],
      outbounds: [
        {
          type: 'vless',
          tag: 'proxy-out',
          server: '203.0.113.10',
          server_port: 443,
          uuid: '00000000-0000-4000-8000-000000000001',
          tls: {
            enabled: true,
            server_name: 'dl.google.com',
            reality: {
              enabled: true,
              public_key: 'TEST_PUBLIC_KEY_PLACEHOLDER_000000000000000',
              short_id: 'a1b2c3d4'
            }
          }
        },
        { type: 'direct', tag: 'direct' }
      ],
      route: {
        rules: [
          { ip_is_private: true, outbound: 'direct' },
          { domain_suffix: ['ru'], outbound: 'direct' }
        ],
        final: 'proxy-out'
      }
    }

    const changed = migrateLegacyConfig(fullLegacyProfile)
    expect(changed).toBe(true)

    expect(fullLegacyProfile.inbounds[0].address).toEqual(['172.19.0.1/30'])
    expect(fullLegacyProfile.inbounds[0].stack).toBe('system')
    expect(fullLegacyProfile.log.level).toBe('warn')
    expect(fullLegacyProfile.outbounds[0].tls.server_name).toBe('dl.google.com')
    expect(fullLegacyProfile.outbounds[0].tls.reality.short_id).toBe('a1b2c3d4')
    expect(fullLegacyProfile.dns.reverse_mapping).toBe(true)

    const exePath = path.resolve(process.cwd(), 'sing-box/sing-box.exe')
    if (fs.existsSync(exePath)) {
      const tmpPath = path.join(os.tmpdir(), `legacy-migrated-${Date.now()}.json`)
      try {
        fs.writeFileSync(tmpPath, JSON.stringify(fullLegacyProfile, null, 2), 'utf-8')
        expect(() => {
          execFileSync(exePath, ['check', '-c', tmpPath], { stdio: 'pipe' })
        }).not.toThrow()
      } finally {
        if (fs.existsSync(tmpPath)) {
          fs.unlinkSync(tmpPath)
        }
      }
    }
  })

  it('should validate Configs/samples/template.json with real sing-box binary', () => {
    const exePath = path.resolve(process.cwd(), 'sing-box/sing-box.exe')
    const templatePath = path.resolve(process.cwd(), 'Configs/samples/template.json')
    if (fs.existsSync(exePath) && fs.existsSync(templatePath)) {
      expect(() => {
        execFileSync(exePath, ['check', '-c', templatePath], { stdio: 'pipe' })
      }).not.toThrow()
    }
  })

  it('should strip brackets from IPv6 server literals, generate /128 direct rule, and sanitize negative Hysteria2 bandwidths', () => {
    const ipv6Link = 'vless://11111111-2222-3333-4444-555555555555@[2001:db8::1]:443?type=tcp&security=reality&pbk=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA&sid=0123456789abcdef&sni=github.com#IPv6Node'
    const { config: ipv6Cfg } = convertVlessToSingBoxConfig(ipv6Link, 'home')
    const outbounds = ipv6Cfg.outbounds as Record<string, unknown>[]
    expect(outbounds[0].server).toBe('2001:db8::1')
    const routeRules = (ipv6Cfg.route as Record<string, unknown>).rules as Record<string, unknown>[]
    expect(routeRules.some(r => Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('2001:db8::1/128') && r.outbound === 'direct')).toBe(true)

    const exePath = path.resolve(process.cwd(), 'sing-box/sing-box.exe')
    if (fs.existsSync(exePath)) {
      const tmpPath = path.join(os.tmpdir(), `singbox-ipv6-${Date.now()}.json`)
      try {
        fs.writeFileSync(tmpPath, JSON.stringify(ipv6Cfg, null, 2), 'utf-8')
        expect(() => execFileSync(exePath, ['check', '-c', tmpPath], { stdio: 'pipe' })).not.toThrow()
      } finally {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
      }
    }

    const negHy2Link = 'hysteria2://pass@203.0.113.10:8443?upmbps=-50&downmbps=0&sni=203.0.113.10#NegBw'
    const { config: hy2Cfg } = convertVlessToSingBoxConfig(negHy2Link, 'home')
    const hy2Out = (hy2Cfg.outbounds as Record<string, unknown>[])[0]
    expect(hy2Out.up_mbps).toBeUndefined()
    expect(hy2Out.down_mbps).toBeUndefined()
  })

  it('should parse Hysteria 2 mport/ports for port hopping, use adaptive BBR when bandwidth omitted, and pass sing-box check', () => {
    const mportLink = 'hysteria2://SecretPass123@203.0.113.10:8443?security=tls&sni=203.0.113.10&mport=20000-50000#NL-Hy2-Hop'
    const { config, name } = convertVlessToSingBoxConfig(mportLink, 'home')
    expect(name).toBe('NL-Hy2-Hop')

    const proxyOut = (config.outbounds as Record<string, unknown>[])[0]
    expect(proxyOut.type).toBe('hysteria2')
    expect(proxyOut.server_port).toBe(8443)
    expect(proxyOut.server_ports).toEqual(['20000:50000'])
    expect(proxyOut.hop_interval).toBe('30s')
    // Adaptive BBR: no hardcoded up_mbps/down_mbps when omitted in URI
    expect(proxyOut.up_mbps).toBeUndefined()
    expect(proxyOut.down_mbps).toBeUndefined()

    // Multi-range + single port + custom hop-interval via `ports=` alias
    const multiPortLink = 'hy2://SecretPass123@203.0.113.10:8443?sni=203.0.113.10&ports=8443,20000-30000,40000:50000,bad,70000-80000,20000-30000&hop_interval=15#NL-Multi'
    const { config: multiCfg } = convertVlessToSingBoxConfig(multiPortLink, 'home')
    const multiOut = (multiCfg.outbounds as Record<string, unknown>[])[0]
    expect(multiOut.server_ports).toEqual(['8443:8443', '20000:30000', '40000:50000'])
    expect(multiOut.hop_interval).toBe('15s')

    const exePath = path.resolve(process.cwd(), 'sing-box/sing-box.exe')
    if (fs.existsSync(exePath)) {
      for (const [label, cfg] of [['mport', config], ['multi', multiCfg]] as const) {
        const tmpPath = path.join(os.tmpdir(), `singbox-hy2-${label}-${Date.now()}.json`)
        try {
          fs.writeFileSync(tmpPath, JSON.stringify(cfg, null, 2), 'utf-8')
          expect(() => execFileSync(exePath, ['check', '-c', tmpPath], { stdio: 'pipe' })).not.toThrow()
        } finally {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
        }
      }
    }
  })

  it('should preserve multi-outbound cascade rules, resolve proxy-nl/route.final, deduplicate torrent trackers, and validate with sing-box', () => {
    const cascadeConfig: Record<string, unknown> = {
      log: { level: 'warn', timestamp: true },
      dns: {
        servers: [
          { tag: 'dns-direct', type: 'udp', server: '77.88.8.8', server_port: 53, detour: 'direct' },
          { tag: 'dns-remote', type: 'udp', server: '8.8.8.8', server_port: 53, detour: 'proxy-nl' }
        ],
        rules: [
          { domain_suffix: ['rutracker.org'], server: 'dns-remote' },
          { domain_suffix: ['rutracker.org', 'rutor.info'], server: 'dns-remote' },
          { domain_suffix: ['ru'], server: 'dns-direct' }
        ],
        final: 'dns-remote',
        strategy: 'ipv4_only',
        reverse_mapping: true
      },
      inbounds: [
        {
          type: 'tun',
          tag: 'tun-in',
          interface_name: 'singbox-tun0',
          address: ['172.19.0.1/30'],
          dns_address: ['172.19.0.2'],
          stack: 'system',
          auto_route: true,
          strict_route: true
        }
      ],
      outbounds: [
        {
          type: 'vless',
          tag: 'proxy-nl',
          server: '203.0.113.10',
          server_port: 443,
          uuid: '00000000-0000-4000-8000-000000000001',
          flow: 'xtls-rprx-vision',
          tls: {
            enabled: true,
            server_name: 'github.com',
            utls: { enabled: true, fingerprint: 'firefox' },
            reality: { enabled: true, public_key: 'TEST_PUBLIC_KEY_PLACEHOLDER_000000000000000', short_id: 'a1b2c3d4' }
          }
        },
        {
          type: 'http',
          tag: 'proxy-us',
          server: '203.0.113.10',
          server_port: 8080,
          detour: 'proxy-nl'
        },
        { type: 'direct', tag: 'direct', domain_resolver: 'dns-direct' }
      ],
      route: {
        auto_detect_interface: true,
        default_domain_resolver: 'dns-direct',
        find_process: true,
        rules: [
          { action: 'sniff' },
          { protocol: 'dns', action: 'hijack-dns' },
          { ip_cidr: ['172.19.0.2/32'], action: 'reject' },
          { protocol: 'quic', action: 'reject' },
          { ip_is_private: true, outbound: 'direct' },
          { ip_cidr: ['224.0.0.0/4'], outbound: 'direct' },
          { ip_cidr: ['149.154.160.0/20'], outbound: 'proxy-nl' },
          { domain_suffix: ['rutracker.org'], outbound: 'proxy-nl' },
          { domain_suffix: ['rutracker.org', 'rutor.info'], outbound: 'proxy-us' },
          { process_name: ['qbittorrent.exe'], outbound: 'direct' },
          { domain_suffix: ['ru'], outbound: 'direct' },
          { domain_suffix: ['openai.com', 'claude.ai'], outbound: 'proxy-us' },
          { domain_suffix: ['youtube.com'], outbound: 'proxy-nl' }
        ],
        final: 'proxy-nl'
      }
    }

    expect(migrateLegacyConfig(cascadeConfig)).toBe(true)

    const dnsRules = (cascadeConfig.dns as any).rules as Record<string, unknown>[]
    const dnsTrackerRules = dnsRules.filter(r => Array.isArray(r.domain_suffix) && (r.domain_suffix as string[]).includes('rutracker.org'))
    expect(dnsTrackerRules).toHaveLength(1)
    expect(dnsTrackerRules[0].domain_suffix).toEqual(TORRENT_TRACKER_DOMAINS)

    const routeRules = (cascadeConfig.route as any).rules as Record<string, unknown>[]
    // Must NEVER inject dangling proxy-out rules into cascade
    expect(routeRules.some(r => r.outbound === 'proxy-out')).toBe(false)

    // Deduplicated torrent tracker rule preserves proxy-nl outbound
    const trackerRules = routeRules.filter(r => Array.isArray(r.domain_suffix) && (r.domain_suffix as string[]).includes('rutracker.org'))
    expect(trackerRules).toHaveLength(1)
    expect(trackerRules[0].outbound).toBe('proxy-nl')
    expect(trackerRules[0].domain_suffix).toEqual(TORRENT_TRACKER_DOMAINS)

    // Telegram rule preserved on proxy-nl
    const tgRule = routeRules.find(r => Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('149.154.160.0/20'))
    expect(tgRule?.outbound).toBe('proxy-nl')

    // Cascade AI/streaming split preserved intact (not overwritten!)
    const aiRule = routeRules.find(r => Array.isArray(r.domain_suffix) && (r.domain_suffix as string[]).includes('openai.com'))
    expect(aiRule?.outbound).toBe('proxy-us')
    expect(aiRule?.domain_suffix).toEqual(['openai.com', 'claude.ai'])
    const ytRule = routeRules.find(r => Array.isArray(r.domain_suffix) && (r.domain_suffix as string[]).includes('youtube.com'))
    expect(ytRule?.outbound).toBe('proxy-nl')

    // Missing Discord UDP rule uses resolved route.final (proxy-nl), not proxy-out
    const discordUdp = routeRules.find(r => r.network === 'udp' && Array.isArray(r.port_range))
    expect(discordUdp?.outbound).toBe('proxy-nl')

    // Existing github.com SNI preserved for backward compatibility
    expect((cascadeConfig.outbounds as any[])[0].tls.server_name).toBe('github.com')

    // Idempotent on second pass
    expect(migrateLegacyConfig(cascadeConfig)).toBe(false)

    const exePath = path.resolve(process.cwd(), 'sing-box/sing-box.exe')
    if (fs.existsSync(exePath)) {
      const tmpPath = path.join(os.tmpdir(), `singbox-cascade-${Date.now()}.json`)
      try {
        fs.writeFileSync(tmpPath, JSON.stringify(cascadeConfig, null, 2), 'utf-8')
        expect(() => execFileSync(exePath, ['check', '-c', tmpPath], { stdio: 'pipe' })).not.toThrow()
      } finally {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
      }
    }
  })

  it('should clamp Hysteria 2 hop_interval to sing-box minimum 5s and support bandwidth param aliases', () => {
    expect(parseHopInterval(undefined)).toBe('30s')
    expect(parseHopInterval('')).toBe('30s')
    expect(parseHopInterval('0s')).toBe('30s')
    expect(parseHopInterval('bad')).toBe('30s')
    expect(parseHopInterval('1s')).toBe('5s')
    expect(parseHopInterval('4')).toBe('5s')
    expect(parseHopInterval('5s')).toBe('5s')
    expect(parseHopInterval('1m')).toBe('1m')
    expect(parseHopInterval('2h')).toBe('2h')

    const lowHopUri = 'hysteria2://SecretPass123@203.0.113.10:8443?mport=20000-50000&hop_interval=2s&up_mbps=50mbps&down=120#ClampHop'
    const { config } = convertVlessToSingBoxConfig(lowHopUri, 'home')
    const out = (config.outbounds as Record<string, unknown>[])[0]
    expect(out.hop_interval).toBe('5s')
    expect(out.up_mbps).toBe(50)
    expect(out.down_mbps).toBe(120)

    const garbageBwUri = 'hysteria2://SecretPass123@203.0.113.10:8443?up=100abc&down_mbps=0#AdaptiveBbr'
    const { config: bbrCfg } = convertVlessToSingBoxConfig(garbageBwUri, 'home')
    const bbrOut = (bbrCfg.outbounds as Record<string, unknown>[])[0]
    expect(bbrOut.up_mbps).toBeUndefined()
    expect(bbrOut.down_mbps).toBeUndefined()

    // Verify VPS Office WS subscription URI without explicit sni= parses cleanly with IP SNI fallback
    const officeSubUri = 'vless://00000000-0000-4000-8000-000000000002@203.0.113.10:2096?host=&path=%2Foffice-ws&security=tls&type=ws#Office'
    const { config: officeCfg } = convertVlessToSingBoxConfig(officeSubUri, 'office')
    const officeOut = (officeCfg.outbounds as Record<string, unknown>[])[0]
    expect((officeOut.tls as any).server_name).toBe('203.0.113.10')
    expect((officeOut.transport as any).path).toBe('/office-ws')
    expect((officeOut.transport as any).headers).toBeUndefined()

    const exePath = path.resolve(process.cwd(), 'sing-box/sing-box.exe')
    if (fs.existsSync(exePath)) {
      for (const [label, cfg] of [['clamphop', config], ['office-sub', officeCfg]] as const) {
        const tmpPath = path.join(os.tmpdir(), `singbox-${label}-${Date.now()}.json`)
        try {
          fs.writeFileSync(tmpPath, JSON.stringify(cfg, null, 2), 'utf-8')
          expect(() => execFileSync(exePath, ['check', '-c', tmpPath], { stdio: 'pipe' })).not.toThrow()
        } finally {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
        }
      }
    }
  })

  it('should heal pre-v2.0.4 dangling proxy-out rules in cascades and preserve cascade DNS splits', () => {
    const corruptedCascade: Record<string, unknown> = {
      log: { level: 'warn', timestamp: true },
      dns: {
        servers: [
          { tag: 'dns-direct', type: 'udp', server: '77.88.8.8', server_port: 53, detour: 'direct' },
          { tag: 'dns-remote', type: 'udp', server: '8.8.8.8', server_port: 53, detour: 'proxy-nl' },
          { tag: 'dns-us', type: 'udp', server: '1.1.1.1', server_port: 53, detour: 'proxy-us' }
        ],
        rules: [
          { domain_suffix: ['rutracker.org'], server: 'dns-remote' },
          { domain_suffix: ['openai.com', 'claude.ai'], server: 'dns-us' },
          { domain_suffix: ['youtube.com'], server: 'dns-remote' }
        ],
        final: 'dns-remote',
        strategy: 'ipv4_only',
        reverse_mapping: true
      },
      inbounds: [
        {
          type: 'tun',
          tag: 'tun-in',
          interface_name: 'singbox-tun0',
          address: ['172.19.0.1/30'],
          dns_address: ['172.19.0.2'],
          stack: 'system',
          auto_route: true,
          strict_route: true
        }
      ],
      outbounds: [
        {
          type: 'vless',
          tag: 'proxy-nl',
          server: '203.0.113.10',
          server_port: 443,
          uuid: '00000000-0000-4000-8000-000000000001',
          flow: 'xtls-rprx-vision',
          tls: {
            enabled: true,
            server_name: 'www.mozilla.org',
            utls: { enabled: true, fingerprint: 'firefox' },
            reality: { enabled: true, public_key: 'TEST_PUBLIC_KEY_PLACEHOLDER_000000000000000', short_id: 'a1b2c3d4' }
          }
        },
        {
          type: 'http',
          tag: 'proxy-us',
          server: '203.0.113.10',
          server_port: 8080,
          detour: 'proxy-nl'
        },
        { type: 'direct', tag: 'direct', domain_resolver: 'dns-direct' }
      ],
      route: {
        auto_detect_interface: true,
        default_domain_resolver: 'dns-direct',
        find_process: true,
        rules: [
          { action: 'sniff' },
          { protocol: 'dns', action: 'hijack-dns' },
          { ip_cidr: ['172.19.0.2/32'], action: 'reject' },
          { protocol: 'quic', action: 'reject' },
          { ip_is_private: true, outbound: 'direct' },
          { ip_cidr: ['224.0.0.0/4'], outbound: 'direct' },
          // Pre-v2.0.4 dangling proxy-out duplicates + solo dangling rules:
          { ip_cidr: ['149.154.160.0/20'], outbound: 'proxy-out' },
          { ip_cidr: ['149.154.160.0/20'], outbound: 'proxy-nl' },
          { domain_suffix: ['rutracker.org'], outbound: 'proxy-out' },
          { domain_suffix: ['rutracker.org'], outbound: 'proxy-nl' },
          { process_name: TORRENT_PROCESSES, outbound: 'direct' },
          { domain_suffix: ['openai.com', 'claude.ai'], outbound: 'proxy-us' },
          { domain_suffix: STREAMING_AND_AI_DOMAINS, outbound: 'proxy-out' },
          { network: 'udp', port_range: ['19294:19344', '50000:50100'], outbound: 'proxy-out' }
        ],
        final: 'proxy-nl'
      }
    }

    expect(migrateLegacyConfig(corruptedCascade)).toBe(true)

    // Cascade DNS split (openai.com -> dns-us) must be preserved intact!
    const dnsRules = (corruptedCascade.dns as any).rules as Record<string, unknown>[]
    const aiDns = dnsRules.find(r => Array.isArray(r.domain_suffix) && (r.domain_suffix as string[]).includes('openai.com'))
    expect(aiDns?.server).toBe('dns-us')
    expect(aiDns?.domain_suffix).toEqual(['openai.com', 'claude.ai'])

    // ZERO dangling proxy-out rules may survive
    const routeRules = (corruptedCascade.route as any).rules as Record<string, unknown>[]
    expect(routeRules.some(r => r.outbound === 'proxy-out')).toBe(false)

    // Deduplicated Telegram, tracker, and healed solo Discord UDP rules all point to valid outbounds
    expect(routeRules.filter(r => Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('149.154.160.0/20'))).toHaveLength(1)
    expect(routeRules.filter(r => Array.isArray(r.domain_suffix) && (r.domain_suffix as string[]).includes('rutracker.org'))).toHaveLength(1)
    const discordUdp = routeRules.find(r => r.network === 'udp' && Array.isArray(r.port_range))
    expect(discordUdp?.outbound).toBe('proxy-nl')
    const aiRoute = routeRules.find(r => Array.isArray(r.domain_suffix) && (r.domain_suffix as string[]).includes('openai.com'))
    expect(aiRoute?.outbound).toBe('proxy-us')

    // Idempotent on second pass
    expect(migrateLegacyConfig(corruptedCascade)).toBe(false)

    const exePath = path.resolve(process.cwd(), 'sing-box/sing-box.exe')
    if (fs.existsSync(exePath)) {
      const tmpPath = path.join(os.tmpdir(), `singbox-healed-cascade-${Date.now()}.json`)
      try {
        fs.writeFileSync(tmpPath, JSON.stringify(corruptedCascade, null, 2), 'utf-8')
        expect(() => execFileSync(exePath, ['check', '-c', tmpPath], { stdio: 'pipe' })).not.toThrow()
      } finally {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
      }
    }
  })

  it('should validate generated config using real sing-box binary if present', () => {
    const { config } = convertVlessToSingBoxConfig(sampleVlessReality, 'home')
    const exePath = path.resolve(process.cwd(), 'sing-box/sing-box.exe')

    if (fs.existsSync(exePath)) {
      const tmpPath = path.join(os.tmpdir(), `singbox-validate-${Date.now()}.json`)
      try {
        fs.writeFileSync(tmpPath, JSON.stringify(config, null, 2), 'utf-8')
        expect(() => {
          execFileSync(exePath, ['check', '-c', tmpPath], { stdio: 'pipe' })
        }).not.toThrow()
      } finally {
        if (fs.existsSync(tmpPath)) {
          fs.unlinkSync(tmpPath)
        }
      }
    }
  })
})

