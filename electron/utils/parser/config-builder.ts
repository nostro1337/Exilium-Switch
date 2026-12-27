import type { AppMode } from '../../../shared/types'
import {
  TELEGRAM_IP_CIDRS,
  RUSSIAN_AND_CIS_DOMAINS,
  DISCORD_DOMAINS,
  STREAMING_AND_AI_DOMAINS,
  TORRENT_TRACKER_DOMAINS,
  TORRENT_PROCESSES,
  DISCORD_VOICE_UDP_PORTS
} from './routing-rules'
import { parseProxyUri } from './uri-parser'

export interface OfficeNetworkOptions {
  corpDnsServers?: string[]
  corpDomainSuffixes?: string[]
  corpCidrs?: string[]
}

const DEFAULT_OFFICE_DOMAIN_SUFFIXES = ['local', 'lan', 'corp', 'internal', 'intranet']

export function buildSingBoxConfig(
  proxyOutbound: Record<string, unknown>,
  server: string,
  mode: AppMode = 'home',
  officeOptions?: OfficeNetworkOptions
): Record<string, unknown> {
  const isOffice = mode === 'office'
  const isIpv4Address = /^(\d{1,3}\.){3}\d{1,3}$/.test(server)
  const isIpv6Address = server.includes(':')
  const routeDirectRule = isIpv4Address
    ? { ip_cidr: [`${server}/32`], outbound: 'direct' }
    : isIpv6Address
    ? { ip_cidr: [`${server}/128`], outbound: 'direct' }
    : { domain: [server], outbound: 'direct' }

  const dnsServers: Record<string, unknown>[] = []
  const dnsRules: Record<string, unknown>[] = []
  const corpSuffixes =
    officeOptions?.corpDomainSuffixes && officeOptions.corpDomainSuffixes.length > 0
      ? officeOptions.corpDomainSuffixes
      : DEFAULT_OFFICE_DOMAIN_SUFFIXES

  if (isOffice) {
    const corpDns = (officeOptions?.corpDnsServers || []).filter(Boolean)
    if (corpDns.length > 0) {
      corpDns.forEach((dnsIp, idx) => {
        dnsServers.push({
          tag: idx === 0 ? 'dns-corp-primary' : `dns-corp-backup-${idx}`,
          type: 'udp',
          server: dnsIp,
          server_port: 53,
          detour: 'direct'
        })
      })
      dnsRules.push({
        domain_suffix: corpSuffixes,
        server: 'dns-corp-primary'
      })
    } else {
      dnsServers.push({ tag: 'dns-corp-local', type: 'local' })
      dnsRules.push({
        domain_suffix: corpSuffixes,
        server: 'dns-corp-local'
      })
    }
  }

  dnsServers.push(
    { tag: 'dns-direct', type: 'udp', server: '77.88.8.8', server_port: 53, detour: 'direct' },
    { tag: 'dns-remote', type: 'udp', server: '8.8.8.8', server_port: 53, detour: 'proxy-out' }
  )

  // Real-IP Split DNS (avoid FakeIP on Windows to preserve Discord WebRTC voice, RMS, and 1C)
  dnsRules.push(
    { domain_suffix: TORRENT_TRACKER_DOMAINS, server: 'dns-remote' },
    { domain_suffix: RUSSIAN_AND_CIS_DOMAINS, server: 'dns-direct' },
    { domain_suffix: DISCORD_DOMAINS, server: 'dns-remote' },
    { domain_suffix: STREAMING_AND_AI_DOMAINS, server: 'dns-remote' }
  )

  const routeRules: Record<string, unknown>[] = [
    { action: 'sniff' },
    { protocol: 'dns', action: 'hijack-dns' },
    { ip_cidr: ['172.19.0.2/32'], action: 'reject' },
    routeDirectRule,
    { protocol: 'quic', action: 'reject' },
    ...(!isIpv6Address ? [{ ip_version: 6, action: 'reject' }] : [])
  ]

  if (isOffice) {
    if (officeOptions?.corpCidrs && officeOptions.corpCidrs.length > 0) {
      routeRules.push({
        ip_cidr: officeOptions.corpCidrs,
        outbound: 'direct'
      })
    }
    routeRules.push(
      {
        domain_suffix: corpSuffixes,
        outbound: 'direct'
      },
      {
        port: [7070],
        outbound: 'direct'
      }
    )
  }

  routeRules.push(
    { ip_is_private: true, outbound: 'direct' },
    { ip_cidr: ['224.0.0.0/4'], outbound: 'direct' },
    { ip_cidr: TELEGRAM_IP_CIDRS, outbound: 'proxy-out' },
    { domain_suffix: TORRENT_TRACKER_DOMAINS, outbound: 'proxy-out' },
    { process_name: TORRENT_PROCESSES, outbound: 'direct' },
    { domain_suffix: RUSSIAN_AND_CIS_DOMAINS, outbound: 'direct' },
    { domain_suffix: DISCORD_DOMAINS, outbound: 'proxy-out' },
    { domain_suffix: STREAMING_AND_AI_DOMAINS, outbound: 'proxy-out' },
    {
      network: 'udp',
      port_range: DISCORD_VOICE_UDP_PORTS,
      outbound: 'proxy-out'
    }
  )

  return {
    log: { level: 'warn', timestamp: true },
    dns: {
      servers: dnsServers,
      rules: dnsRules,
      final: 'dns-remote',
      strategy: 'ipv4_only',
      cache_capacity: 10000,
      reverse_mapping: true
    },
    inbounds: [
      {
        type: 'tun',
        tag: 'tun-in',
        interface_name: 'singbox-tun0',
        address: ['172.19.0.1/30'],
        dns_address: ['172.19.0.2'],
        mtu: 1400,
        auto_route: true,
        strict_route: true,
        endpoint_independent_nat: true,
        stack: 'system'
      }
    ],
    outbounds: [
      proxyOutbound,
      { type: 'direct', tag: 'direct', domain_resolver: 'dns-direct' }
    ],
    route: {
      auto_detect_interface: true,
      default_domain_resolver: 'dns-direct',
      find_process: true,
      rules: routeRules,
      final: 'proxy-out'
    }
  }
}

export function convertVlessToSingBoxConfig(
  vlessUrl: string,
  mode: AppMode = 'home',
  officeOptions?: OfficeNetworkOptions
): { config: Record<string, unknown>; name: string } {
  const { baseName, server, outbound } = parseProxyUri(vlessUrl)
  const config = buildSingBoxConfig(outbound, server, mode, officeOptions)
  return { config, name: baseName }
}

export const convertProxyLinkToSingBoxConfig = convertVlessToSingBoxConfig
