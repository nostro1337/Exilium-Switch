import {
  DEFAULT_REALITY_SNI,
  DEFAULT_UTLS_FINGERPRINT,
  TELEGRAM_IP_CIDRS,
  DISCORD_DOMAINS,
  STREAMING_AND_AI_DOMAINS,
  TORRENT_TRACKER_DOMAINS,
  TORRENT_PROCESSES,
  DISCORD_VOICE_UDP_PORTS
} from './routing-rules'

function arraysEqual(a: unknown[], b: unknown[]): boolean {
  if (!Array.isArray(a) || !Array.isArray(b)) return false
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

function hasOutboundTag(config: Record<string, unknown>, tag: string): boolean {
  if (!Array.isArray(config.outbounds)) return false
  return (config.outbounds as Record<string, unknown>[]).some(o => o && o.tag === tag)
}

function hasDnsServerTag(config: Record<string, unknown>, tag: string): boolean {
  if (!config.dns || typeof config.dns !== 'object') return false
  const dns = config.dns as Record<string, unknown>
  if (!Array.isArray(dns.servers)) return false
  return (dns.servers as Record<string, unknown>[]).some(s => s && s.tag === tag)
}

const NON_PROXY_OUTBOUND_TYPES = new Set(['direct', 'block', 'dns'])
const NON_PROXY_OUTBOUND_TAGS = new Set(['direct', 'block', 'reject', 'dns-out'])

function getProxyOutboundTags(config: Record<string, unknown>): string[] {
  if (!Array.isArray(config.outbounds)) return []
  const tags: string[] = []
  for (const o of config.outbounds as Record<string, unknown>[]) {
    if (!o || typeof o !== 'object') continue
    const tag = typeof o.tag === 'string' ? o.tag.trim() : ''
    const type = typeof o.type === 'string' ? o.type.trim().toLowerCase() : ''
    if (!tag || NON_PROXY_OUTBOUND_TAGS.has(tag) || NON_PROXY_OUTBOUND_TYPES.has(type)) continue
    tags.push(tag)
  }
  return tags
}

function isMultiOutboundCascade(config: Record<string, unknown>): boolean {
  return getProxyOutboundTags(config).length > 1
}

/**
 * Resolves the effective default proxy outbound tag for Exilium-managed configs
 * (supports standard `proxy-out`, `route.final`, and cascade `proxy-nl`), while
 * returning null for arbitrary third-party configs with custom tag conventions.
 */
function resolveDefaultProxyOutbound(config: Record<string, unknown>): string | null {
  if (!Array.isArray(config.outbounds) || config.outbounds.length === 0) {
    return 'proxy-out'
  }

  const proxyTags = getProxyOutboundTags(config)
  if (proxyTags.length === 0) return null

  const isExiliumManaged =
    hasOutboundTag(config, 'proxy-out') ||
    hasOutboundTag(config, 'proxy-nl') ||
    (hasOutboundTag(config, 'direct') &&
      (hasDnsServerTag(config, 'dns-remote') || hasDnsServerTag(config, 'dns-direct')))

  if (!isExiliumManaged) return null

  const route = config.route && typeof config.route === 'object' ? (config.route as Record<string, unknown>) : null
  const routeFinal = route && typeof route.final === 'string' ? route.final.trim() : ''

  if (routeFinal && proxyTags.includes(routeFinal)) {
    return routeFinal
  }
  if (proxyTags.includes('proxy-nl')) {
    return 'proxy-nl'
  }
  if (proxyTags.includes('proxy-out')) {
    return 'proxy-out'
  }
  return proxyTags[0]
}

function isProxyRouteOutbound(config: Record<string, unknown>, outbound: unknown): boolean {
  if (typeof outbound !== 'string' || !outbound.trim()) return false
  if (NON_PROXY_OUTBOUND_TAGS.has(outbound)) return false
  if (!Array.isArray(config.outbounds) || config.outbounds.length === 0) return true
  return getProxyOutboundTags(config).includes(outbound)
}

function isDanglingProxyOut(config: Record<string, unknown>, outbound: unknown): boolean {
  return (
    outbound === 'proxy-out' &&
    Array.isArray(config.outbounds) &&
    config.outbounds.length > 0 &&
    !hasOutboundTag(config, 'proxy-out')
  )
}

function isStreamingOrAiRule(rule: Record<string, unknown>): boolean {
  if (!Array.isArray(rule.domain_suffix)) return false
  const suffixes = rule.domain_suffix as string[]
  return (
    suffixes.includes('google.com') ||
    suffixes.includes('youtube.com') ||
    suffixes.includes('openai.com') ||
    suffixes.includes('gemini.google.com')
  )
}

function supportsDirectTag(config: Record<string, unknown>): boolean {
  if (!Array.isArray(config.outbounds) || config.outbounds.length === 0) return true
  return hasOutboundTag(config, 'direct')
}

function supportsDnsTag(config: Record<string, unknown>, tag: string): boolean {
  if (!config.dns || typeof config.dns !== 'object') return false
  const dns = config.dns as Record<string, unknown>
  if (!Array.isArray(dns.servers) || dns.servers.length === 0) return true
  return hasDnsServerTag(config, tag)
}

/**
 * Ensures Exilium-managed sing-box configurations have torrent routing rules:
 * - reverse_mapping: true in DNS
 * - DNS rule resolving TORRENT_TRACKER_DOMAINS via dns-remote (only if dns-remote exists)
 * - find_process: true in route block
 * - Multicast 224.0.0.0/4 -> direct (only if direct exists)
 * - TORRENT_TRACKER_DOMAINS -> effective proxy outbound (preserving cascade outbound & deduplicating)
 * - TORRENT_PROCESSES -> direct strictly after tracker rule
 */
export function patchConfigWithTorrentRouting(config: Record<string, unknown>): boolean {
  if (!config || typeof config !== 'object') return false
  let changed = false

  const defaultProxyOutbound = resolveDefaultProxyOutbound(config)
  const canUseDirect = supportsDirectTag(config)
  const canUseDnsRemote = supportsDnsTag(config, 'dns-remote')

  // 1. Ensure reverse_mapping: true in dns block
  if (config.dns && typeof config.dns === 'object') {
    const dns = config.dns as Record<string, unknown>
    if (dns.reverse_mapping !== true) {
      dns.reverse_mapping = true
      changed = true
    }

    if (Array.isArray(dns.rules) && canUseDnsRemote) {
      const dnsRules = dns.rules as Record<string, unknown>[]
      const trackerRuleIndices: number[] = []
      dnsRules.forEach((r, idx) => {
        if (r && Array.isArray(r.domain_suffix) && (r.domain_suffix as string[]).includes('rutracker.org')) {
          trackerRuleIndices.push(idx)
        }
      })

      if (trackerRuleIndices.length === 0) {
        dnsRules.unshift({
          domain_suffix: TORRENT_TRACKER_DOMAINS,
          server: 'dns-remote'
        })
        changed = true
      } else {
        const primaryRule = dnsRules[trackerRuleIndices[0]]
        if (!arraysEqual(primaryRule.domain_suffix as unknown[], TORRENT_TRACKER_DOMAINS)) {
          primaryRule.domain_suffix = TORRENT_TRACKER_DOMAINS
          changed = true
        }
        // Remove any duplicate tracker DNS rules
        for (let i = trackerRuleIndices.length - 1; i >= 1; i--) {
          dnsRules.splice(trackerRuleIndices[i], 1)
          changed = true
        }
      }
    }
  }

  // 2. Ensure find_process: true and routing rules in route block
  if (config.route && typeof config.route === 'object') {
    const route = config.route as Record<string, unknown>
    if (route.find_process !== true) {
      route.find_process = true
      changed = true
    }

    if (Array.isArray(route.rules) && defaultProxyOutbound && canUseDirect) {
      const rules = route.rules as Record<string, unknown>[]

      // Ensure multicast rule exists
      const hasMulticast = rules.some(
        r => Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('224.0.0.0/4')
      )
      if (!hasMulticast) {
        const privIdx = rules.findIndex(r => r.ip_is_private === true)
        const insertIdx = privIdx !== -1 ? privIdx + 1 : rules.length
        rules.splice(insertIdx, 0, { ip_cidr: ['224.0.0.0/4'], outbound: 'direct' })
        changed = true
      }

      // Ensure tracker rule exists (preserving any existing proxy outbound in cascades),
      // heal any dangling `proxy-out` left by legacy migrations, and deduplicate
      const trackerIndices: number[] = []
      rules.forEach((r, idx) => {
        if (
          r &&
          Array.isArray(r.domain_suffix) &&
          (r.domain_suffix as string[]).includes('rutracker.org') &&
          (isProxyRouteOutbound(config, r.outbound) || isDanglingProxyOut(config, r.outbound))
        ) {
          trackerIndices.push(idx)
        }
      })

      let trackerIdx: number
      if (trackerIndices.length === 0) {
        const multiIdx = rules.findIndex(
          r => Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('224.0.0.0/4')
        )
        const insertIdx = multiIdx !== -1 ? multiIdx + 1 : rules.length
        rules.splice(insertIdx, 0, { domain_suffix: TORRENT_TRACKER_DOMAINS, outbound: defaultProxyOutbound })
        trackerIdx = insertIdx
        changed = true
      } else {
        // Prefer keeping the first rule with a valid proxy outbound (e.g. proxy-nl) over a dangling proxy-out
        const keepIdx =
          trackerIndices.find(idx => isProxyRouteOutbound(config, rules[idx].outbound)) ?? trackerIndices[0]
        for (let i = trackerIndices.length - 1; i >= 0; i--) {
          const idx = trackerIndices[i]
          if (idx !== keepIdx) {
            rules.splice(idx, 1)
            changed = true
          }
        }
        trackerIdx = rules.findIndex(
          r =>
            r &&
            Array.isArray(r.domain_suffix) &&
            (r.domain_suffix as string[]).includes('rutracker.org') &&
            (isProxyRouteOutbound(config, r.outbound) || isDanglingProxyOut(config, r.outbound))
        )
        const trackerRule = rules[trackerIdx]
        if (isDanglingProxyOut(config, trackerRule.outbound)) {
          trackerRule.outbound = defaultProxyOutbound
          changed = true
        }
        if (!arraysEqual(trackerRule.domain_suffix as unknown[], TORRENT_TRACKER_DOMAINS)) {
          trackerRule.domain_suffix = TORRENT_TRACKER_DOMAINS
          changed = true
        }
      }

      // Ensure torrent process rule exists and is positioned strictly after tracker rule
      const procIdx = rules.findIndex(
        r =>
          Array.isArray(r.process_name) &&
          (r.process_name as string[]).includes('qbittorrent.exe') &&
          r.outbound === 'direct'
      )
      if (procIdx === -1) {
        rules.splice(trackerIdx + 1, 0, { process_name: TORRENT_PROCESSES, outbound: 'direct' })
        changed = true
      } else {
        const procRule = rules[procIdx]
        if (!arraysEqual(procRule.process_name as unknown[], TORRENT_PROCESSES)) {
          procRule.process_name = TORRENT_PROCESSES
          changed = true
        }
        if (procIdx < trackerIdx) {
          const [removed] = rules.splice(procIdx, 1)
          const newTrackerIdx = rules.findIndex(
            r =>
              Array.isArray(r.domain_suffix) &&
              (r.domain_suffix as string[]).includes('rutracker.org') &&
              isProxyRouteOutbound(config, r.outbound)
          )
          rules.splice(newTrackerIdx + 1, 0, removed)
          changed = true
        }
      }
    }
  }

  return changed
}

/**
 * Migrates legacy sing-box configurations to modern sing-box 1.14 standards
 * without breaking custom JSON configs that define their own outbound or DNS tags.
 * Idempotent: returns true if modified, false if already up-to-date.
 */
export function migrateLegacyConfig(config: Record<string, unknown>): boolean {
  if (!config || typeof config !== 'object') return false
  let changed = false

  const defaultProxyOutbound = resolveDefaultProxyOutbound(config)
  const isCascade = isMultiOutboundCascade(config)
  const canUseDnsDirect = hasDnsServerTag(config, 'dns-direct')
  const canUseDnsRemote = supportsDnsTag(config, 'dns-remote')

  // 0. Reduce excessive info logging to warn
  if (config.log && typeof config.log === 'object') {
    const log = config.log as Record<string, unknown>
    if (log.level === 'info') {
      log.level = 'warn'
      changed = true
    }
  }

  // 1. Torrent routing patch (respects tag existence)
  if (patchConfigWithTorrentRouting(config)) {
    changed = true
  }

  // 2. Tun inbounds: remove IPv6 addresses, use system stack, explicit dns_address
  if (Array.isArray(config.inbounds)) {
    for (const inbound of config.inbounds as Record<string, unknown>[]) {
      if (!inbound || typeof inbound !== 'object') continue
      if (inbound.type === 'tun') {
        if (Array.isArray(inbound.address)) {
          const original = inbound.address as unknown[]
          const ipv4Only = original.filter(a => typeof a === 'string' && !a.includes(':')) as string[]
          if (ipv4Only.length !== original.length) {
            inbound.address = ipv4Only.length > 0 ? ipv4Only : ['172.19.0.1/30']
            changed = true
          } else if (inbound.address.length === 0) {
            inbound.address = ['172.19.0.1/30']
            changed = true
          }
        } else if (!inbound.address) {
          inbound.address = ['172.19.0.1/30']
          changed = true
        }

        if (inbound.stack !== 'system') {
          inbound.stack = 'system'
          changed = true
        }

        const addrs = inbound.address as string[]
        if (addrs.includes('172.19.0.1/30') && !arraysEqual(inbound.dns_address as unknown[], ['172.19.0.2'])) {
          inbound.dns_address = ['172.19.0.2']
          changed = true
        }
      }
    }
  }

  // 3. Outbounds optimization & deprecated domain_strategy migration
  if (Array.isArray(config.outbounds)) {
    for (const outbound of config.outbounds as Record<string, unknown>[]) {
      if (!outbound || typeof outbound !== 'object') continue

      // Migrate deprecated sing-box 1.12+ outbound domain_strategy -> domain_resolver object
      if ('domain_strategy' in outbound) {
        const legacyStrategy = typeof outbound.domain_strategy === 'string' ? outbound.domain_strategy : 'ipv4_only'
        delete outbound.domain_strategy
        if (typeof outbound.domain_resolver === 'string') {
          outbound.domain_resolver = { server: outbound.domain_resolver, strategy: legacyStrategy }
        } else if (!outbound.domain_resolver && canUseDnsDirect) {
          outbound.domain_resolver = { server: 'dns-direct', strategy: legacyStrategy }
        }
        changed = true
      }

      if (outbound.type === 'hysteria2') {
        if (!outbound.domain_resolver && canUseDnsDirect) {
          outbound.domain_resolver = { server: 'dns-direct', strategy: 'ipv4_only' }
          changed = true
        }
        continue
      }

      if (!outbound.domain_resolver && canUseDnsDirect && (outbound.type === 'vless' || outbound.type === 'direct')) {
        outbound.domain_resolver = outbound.type === 'vless'
          ? { server: 'dns-direct', strategy: 'ipv4_only' }
          : 'dns-direct'
        changed = true
      }

      if (outbound.type === 'vless') {
        if (outbound.tcp_fast_open !== false) {
          outbound.tcp_fast_open = false
          changed = true
        }
        if (outbound.tcp_keep_alive !== '30s') {
          outbound.tcp_keep_alive = '30s'
          changed = true
        }
        if (outbound.tcp_keep_alive_interval !== '10s') {
          outbound.tcp_keep_alive_interval = '10s'
          changed = true
        }
        if (outbound.connect_timeout !== '8s') {
          outbound.connect_timeout = '8s'
          changed = true
        }

        const anyTls = outbound.tls as Record<string, unknown> | undefined
        if (anyTls && typeof anyTls === 'object' && (anyTls.enabled === true || (anyTls.reality && typeof anyTls.reality === 'object'))) {
          if (!anyTls.utls || typeof anyTls.utls !== 'object') {
            anyTls.utls = { enabled: true, fingerprint: DEFAULT_UTLS_FINGERPRINT }
            changed = true
          } else {
            const utls = anyTls.utls as Record<string, unknown>
            if (utls.enabled !== true) {
              utls.enabled = true
              changed = true
            }
            if (!utls.fingerprint || utls.fingerprint === 'chrome') {
              utls.fingerprint = DEFAULT_UTLS_FINGERPRINT
              changed = true
            }
          }
        }
      }

      // Migrate deprecated Russian SNI targets on user's known Amsterdam VPS (without clobbering arbitrary custom keys)
      if (outbound.type === 'vless' && outbound.server === '89.124.94.246') {
        const tls = outbound.tls as Record<string, unknown> | undefined
        if (tls && typeof tls === 'object') {
          const reality = tls.reality as Record<string, unknown> | undefined
          if (reality && typeof reality === 'object') {
            if (!tls.server_name || tls.server_name === 'vdsina.ru' || tls.server_name === 'hostkey.ru') {
              tls.server_name = DEFAULT_REALITY_SNI
              changed = true
            }
            // Migrate only the known legacy retired short_id (never clobber custom user-configured short_ids)
            if (reality.short_id === '91c892320e') {
              reality.short_id = 'd2206270cdf067'
              changed = true
            }
            if (!outbound.flow && !outbound.transport) {
              outbound.flow = 'xtls-rprx-vision'
              changed = true
            }
          }
        }
      }
    }
  }

  // 4. DNS rules synchronization (only for configs using Exilium DNS tags)
  if (config.dns && typeof config.dns === 'object') {
    const dns = config.dns as Record<string, unknown>
    if (dns.final === 'dns-direct' && canUseDnsRemote) {
      dns.final = 'dns-remote'
      changed = true
    }
    if (dns.reverse_mapping !== true) {
      dns.reverse_mapping = true
      changed = true
    }

    if (Array.isArray(dns.servers)) {
      const servers = dns.servers as Record<string, unknown>[]
      const filteredServers = servers.filter(s => !(s && (s.tag === 'dns-fakeip' || s.type === 'fakeip')))
      if (filteredServers.length !== servers.length) {
        dns.servers = filteredServers
        changed = true
      }
    }

    if (Array.isArray(dns.rules) && canUseDnsRemote) {
      let dnsRules = dns.rules as Record<string, unknown>[]

      const filteredDnsRules = dnsRules.filter(r => !(r && r.server === 'dns-fakeip' && Array.isArray(r.query_type)))
      if (filteredDnsRules.length !== dnsRules.length) {
        dnsRules = filteredDnsRules
        dns.rules = dnsRules
        changed = true
      }

      // STREAMING_AND_AI_DOMAINS (preserve custom cascade DNS splits!)
      const streamingRule = dnsRules.find(r => r && isStreamingOrAiRule(r))

      if (!streamingRule) {
        dnsRules.push({
          domain_suffix: STREAMING_AND_AI_DOMAINS,
          server: 'dns-remote'
        })
        changed = true
      } else if (!isCascade) {
        if (!arraysEqual(streamingRule.domain_suffix as unknown[], STREAMING_AND_AI_DOMAINS)) {
          streamingRule.domain_suffix = STREAMING_AND_AI_DOMAINS
          changed = true
        }
        if (streamingRule.server !== 'dns-remote') {
          streamingRule.server = 'dns-remote'
          changed = true
        }
      }

      // DISCORD_DOMAINS
      const discordRule = dnsRules.find(
        r => r && Array.isArray(r.domain_suffix) && (r.domain_suffix as string[]).includes('discord.gg')
      )

      if (discordRule) {
        if (!arraysEqual(discordRule.domain_suffix as unknown[], DISCORD_DOMAINS)) {
          discordRule.domain_suffix = DISCORD_DOMAINS
          changed = true
        }
        if (discordRule.server !== 'dns-remote') {
          discordRule.server = 'dns-remote'
          changed = true
        }
      }
    }
  }

  // 5. Route rules synchronization
  if (config.route && typeof config.route === 'object') {
    const route = config.route as Record<string, unknown>
    if (!route.default_domain_resolver && canUseDnsDirect) {
      route.default_domain_resolver = 'dns-direct'
      changed = true
    }
    if (route.auto_detect_interface !== true) {
      route.auto_detect_interface = true
      changed = true
    }
    if (Array.isArray(route.rules)) {
      const rules = route.rules as Record<string, unknown>[]

      // Strip legacy blind port:53 hijack-dns rule
      const blindPort53Idx = rules.findIndex(
        r =>
          r &&
          r.action === 'hijack-dns' &&
          !r.protocol &&
          (r.port === 53 || (Array.isArray(r.port) && r.port.length === 1 && r.port[0] === 53))
      )
      if (blindPort53Idx !== -1) {
        rules.splice(blindPort53Idx, 1)
        const hasSniff = rules.some(r => r && r.action === 'sniff')
        if (!hasSniff) {
          rules.unshift({ action: 'sniff' })
        }
        const hasProtoDns = rules.some(r => r && r.protocol === 'dns' && r.action === 'hijack-dns')
        if (!hasProtoDns) {
          const sniffIdx = rules.findIndex(r => r && r.action === 'sniff')
          rules.splice(sniffIdx !== -1 ? sniffIdx + 1 : 0, 0, { protocol: 'dns', action: 'hijack-dns' })
        }
        changed = true
      }

      // Ensure non-DNS packets to virtual TUN gateway 172.19.0.2 are rejected
      const usesVirtualTunDns =
        Array.isArray(config.inbounds) &&
        (config.inbounds as Record<string, unknown>[]).some(
          inb => inb && inb.type === 'tun' && Array.isArray(inb.dns_address) && (inb.dns_address as string[]).includes('172.19.0.2')
        )
      if (usesVirtualTunDns) {
        const hasGatewayReject = rules.some(
          r => r && r.action === 'reject' && Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('172.19.0.2/32')
        )
        if (!hasGatewayReject) {
          const hijackIdx = rules.findIndex(r => r && r.action === 'hijack-dns')
          let insertIdx = hijackIdx !== -1 ? hijackIdx + 1 : 0
          while (insertIdx < rules.length && rules[insertIdx]?.action === 'hijack-dns') {
            insertIdx++
          }
          rules.splice(insertIdx, 0, { ip_cidr: ['172.19.0.2/32'], action: 'reject' })
          changed = true
        }
      }

      // Reject inner QUIC/HTTP3
      const hasQuicReject = rules.some(r => r && r.protocol === 'quic' && r.action === 'reject')
      if (!hasQuicReject) {
        const hijackIdx = rules.findIndex(r => r && r.action === 'hijack-dns')
        let finalInsertIdx = hijackIdx !== -1 ? hijackIdx + 1 : 0
        while (finalInsertIdx < rules.length && rules[finalInsertIdx]?.action === 'hijack-dns') {
          finalInsertIdx++
        }
        rules.splice(finalInsertIdx, 0, { protocol: 'quic', action: 'reject' })
        changed = true
      }

      // Only inject/align Exilium proxy route rules when an Exilium proxy outbound is resolved
      if (defaultProxyOutbound) {
        // Heal dangling `outbound: "proxy-out"` rules injected by pre-v2.0.4 migrations into cascades
        if (defaultProxyOutbound !== 'proxy-out' && !hasOutboundTag(config, 'proxy-out')) {
          const hasValidTg = rules.some(
            r => r && Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('149.154.160.0/20') && isProxyRouteOutbound(config, r.outbound)
          )
          const hasValidStreaming = rules.some(
            r => r && isStreamingOrAiRule(r) && isProxyRouteOutbound(config, r.outbound)
          )
          const hasValidDiscord = rules.some(
            r => r && Array.isArray(r.domain_suffix) && (r.domain_suffix as string[]).includes('discord.gg') && isProxyRouteOutbound(config, r.outbound)
          )
          const hasValidDiscordUdp = rules.some(
            r => r && r.network === 'udp' && Array.isArray(r.port_range) && (r.port_range as string[]).includes('19294:19344') && isProxyRouteOutbound(config, r.outbound)
          )

          for (let i = rules.length - 1; i >= 0; i--) {
            const r = rules[i]
            if (!r || r.outbound !== 'proxy-out') continue
            const isDupTg = hasValidTg && Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('149.154.160.0/20')
            const isDupStreaming = hasValidStreaming && isStreamingOrAiRule(r)
            const isDupDiscord = hasValidDiscord && Array.isArray(r.domain_suffix) && (r.domain_suffix as string[]).includes('discord.gg')
            const isDupDiscordUdp = hasValidDiscordUdp && r.network === 'udp' && Array.isArray(r.port_range) && (r.port_range as string[]).includes('19294:19344')
            if (isDupTg || isDupStreaming || isDupDiscord || isDupDiscordUdp) {
              rules.splice(i, 1)
            } else {
              r.outbound = defaultProxyOutbound
            }
            changed = true
          }
        }

        const tgIdx = rules.findIndex(
          r =>
            r &&
            Array.isArray(r.ip_cidr) &&
            (r.ip_cidr as string[]).includes('149.154.160.0/20') &&
            isProxyRouteOutbound(config, r.outbound)
        )
        const ruDirectIdx = rules.findIndex(
          r => r && Array.isArray(r.domain_suffix) && (r.domain_suffix as string[]).includes('ru') && r.outbound === 'direct'
        )
        const multiIdx = rules.findIndex(
          r => r && Array.isArray(r.ip_cidr) && (r.ip_cidr as string[]).includes('224.0.0.0/4')
        )
        const safeTargetIdx =
          multiIdx !== -1 && (ruDirectIdx === -1 || multiIdx < ruDirectIdx)
            ? multiIdx + 1
            : ruDirectIdx !== -1
            ? ruDirectIdx
            : rules.length

        if (tgIdx === -1) {
          rules.splice(safeTargetIdx, 0, { ip_cidr: TELEGRAM_IP_CIDRS, outbound: defaultProxyOutbound })
          changed = true
        } else {
          const tgRule = rules[tgIdx]
          if (!arraysEqual(tgRule.ip_cidr as unknown[], TELEGRAM_IP_CIDRS)) {
            tgRule.ip_cidr = TELEGRAM_IP_CIDRS
            changed = true
          }
          if (ruDirectIdx !== -1 && tgIdx > ruDirectIdx) {
            const [removed] = rules.splice(tgIdx, 1)
            const targetIdx = multiIdx !== -1 && multiIdx < ruDirectIdx ? multiIdx + 1 : ruDirectIdx
            rules.splice(targetIdx, 0, removed)
            changed = true
          }
        }

        // STREAMING_AND_AI_DOMAINS (preserve intentional multi-outbound cascade splits!)
        const streamingRouteRule = rules.find(
          r => r && isStreamingOrAiRule(r) && isProxyRouteOutbound(config, r.outbound)
        )

        if (!streamingRouteRule) {
          rules.push({
            domain_suffix: STREAMING_AND_AI_DOMAINS,
            outbound: defaultProxyOutbound
          })
          changed = true
        } else if (!isCascade && !arraysEqual(streamingRouteRule.domain_suffix as unknown[], STREAMING_AND_AI_DOMAINS)) {
          streamingRouteRule.domain_suffix = STREAMING_AND_AI_DOMAINS
          changed = true
        }

        // DISCORD_DOMAINS
        const discordRouteRule = rules.find(
          r =>
            r &&
            Array.isArray(r.domain_suffix) &&
            (r.domain_suffix as string[]).includes('discord.gg') &&
            isProxyRouteOutbound(config, r.outbound)
        )

        if (discordRouteRule && !arraysEqual(discordRouteRule.domain_suffix as unknown[], DISCORD_DOMAINS)) {
          discordRouteRule.domain_suffix = DISCORD_DOMAINS
          changed = true
        }

        // Discord voice UDP range
        const discordUdpRule = rules.find(
          r =>
            r &&
            r.network === 'udp' &&
            Array.isArray(r.port_range) &&
            (r.port_range as string[]).includes('19294:19344') &&
            isProxyRouteOutbound(config, r.outbound)
        )
        if (!discordUdpRule) {
          rules.push({
            network: 'udp',
            port_range: DISCORD_VOICE_UDP_PORTS,
            outbound: defaultProxyOutbound
          })
          changed = true
        } else if (!arraysEqual(discordUdpRule.port_range as unknown[], DISCORD_VOICE_UDP_PORTS)) {
          discordUdpRule.port_range = DISCORD_VOICE_UDP_PORTS
          changed = true
        }
      }
    }
  }

  return changed
}
