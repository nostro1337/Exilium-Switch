import net from 'node:net'
import fs from 'node:fs'
import { execFileAsync, runPowerShell } from '../utils/exec'
import { DEFAULT_PING_TARGET } from '../../shared/constants'
import { ProfileService } from './profile.service'
import type { SavedAdapterDns } from './resident-state'

const VIRTUAL_ADAPTER_PATTERN =
  /sing-?box|wintun|tap|virtual|hyper-v|vethernet|loopback|tailscale|wireguard|zerotier|outline|hotspotshield|radmin|hamachi/i

export class NetworkService {
  private static instance: NetworkService
  private physicalAdaptersCache: string[] | null = null
  private lastAdapterScan = 0
  private readonly adapterCacheTtl = 300000 // 5 minutes (warmed on startup, refreshed on audit/clear)
  private lastTunnelStartTime = 0

  private constructor() {}

  public static getInstance(): NetworkService {
    if (!NetworkService.instance) {
      NetworkService.instance = new NetworkService()
    }
    return NetworkService.instance
  }

  public clearAdapterCache(): void {
    this.physicalAdaptersCache = null
    this.lastAdapterScan = 0
  }

  public notifyTunnelStarted(timestamp = Date.now()): void {
    this.lastTunnelStartTime = timestamp
  }

  public notifyTunnelStopped(): void {
    this.lastTunnelStartTime = 0
  }

  public getLastTunnelStartTime(): number {
    return this.lastTunnelStartTime
  }

  /**
   * Discover active physical network adapters using UTF-8 PowerShell JSON (CP866-safe on Russian Windows),
   * with fallback to netsh and safe defaults.
   */
  public async getPhysicalAdapters(forceRefresh = false): Promise<string[]> {
    const now = Date.now()
    if (!forceRefresh && this.physicalAdaptersCache && (now - this.lastAdapterScan < this.adapterCacheTtl)) {
      return this.physicalAdaptersCache
    }

    // 1. Primary: UTF-8 PowerShell JSON query (immune to CP866 mojibake on Cyrillic adapter names)
    try {
      const psScript = `
        $phys = @(Get-NetAdapter -Physical -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Up' } | Select-Object -ExpandProperty Name)
        if ($phys.Count -eq 0) {
          $phys = @(Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object {
            $_.Status -eq 'Up' -and
            $_.InterfaceDescription -notmatch 'sing-?box|Wintun|TAP|Virtual|Hyper-V|Tailscale|WireGuard|ZeroTier|Outline|HotspotShield|Loopback|Radmin|Hamachi' -and
            $_.Name -notmatch 'sing-?box|Wintun|TAP|Virtual|Hyper-V|vEthernet|Tailscale|WireGuard|ZeroTier|Outline|HotspotShield|Loopback|Radmin|Hamachi'
          } | Select-Object -ExpandProperty Name)
        }
        ConvertTo-Json -InputObject @($phys) -Compress
      `
      const stdout = await runPowerShell(psScript, 8000)
      if (stdout) {
        const parsed = JSON.parse(stdout) as unknown
        const list = Array.isArray(parsed) ? parsed : (typeof parsed === 'string' ? [parsed] : [])
        const names = list
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map(s => s.trim())
          .filter(name => !VIRTUAL_ADAPTER_PATTERN.test(name))

        if (names.length > 0) {
          this.physicalAdaptersCache = names
          this.lastAdapterScan = now
          return names
        }
      }
    } catch {}

    // 2. Fallback: netsh interface show interface (works even if WMI/CIM is degraded)
    try {
      const { stdout } = await execFileAsync('netsh.exe', ['interface', 'show', 'interface'], { timeout: 5000 })
      const lines = stdout.split(/\r?\n/)
      const names: string[] = []

      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith('---') || trimmed.toLowerCase().includes('interface name') || trimmed.toLowerCase().includes('имя интерфейса')) {
          continue
        }
        let state = ''
        let name = ''
        const parts = trimmed.split(/\s{2,}/)
        if (parts.length >= 4) {
          state = parts[1].trim().toLowerCase()
          name = parts.slice(3).join('  ').trim()
        } else {
          const match = trimmed.match(/^\S+\s+(\S+)\s+\S+\s+(.+)$/)
          if (match) {
            state = match[1].toLowerCase()
            name = match[2].trim()
          }
        }
        if (name && state) {
          const isConnected = state === 'connected' || state === 'подключен' || state === 'подключено' || state === 'up'
          if (isConnected && !VIRTUAL_ADAPTER_PATTERN.test(name)) {
            names.push(name)
          }
        }
      }

      if (names.length > 0) {
        this.physicalAdaptersCache = names
        this.lastAdapterScan = now
        return names
      }
    } catch {}

    const fallback = ['Ethernet', 'Ethernet 2', 'Wi-Fi']
    this.physicalAdaptersCache = fallback
    this.lastAdapterScan = now
    return fallback
  }

  /**
   * Read current IPv4 DNS settings (DHCP vs Static) for each adapter before Resident Shield modifies them.
   * Uses fast native netsh (~50ms) for ASCII adapter names with automatic UTF-8 PowerShell fallback.
   */
  public async getAdapterDnsConfigs(adapters: string[]): Promise<SavedAdapterDns[]> {
    if (!adapters.length) return []

    const allAscii = adapters.every(name => /^[\x20-\x7E]+$/.test(name))
    if (allAscii) {
      try {
        const netshResults = await Promise.all(
          adapters.map(async (alias): Promise<SavedAdapterDns | null> => {
            try {
              const { stdout } = await execFileAsync(
                'netsh.exe',
                ['interface', 'ipv4', 'show', 'dnsservers', `name=${alias}`],
                { timeout: 3000 }
              )
              if (!stdout || !stdout.trim()) return null
              const isDhcp = /\bDHCP\b/i.test(stdout)
              const ipv4Matches = stdout.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || []
              const serverAddresses = Array.from(new Set(ipv4Matches))
              // Require either explicit DHCP marker or at least one IPv4 / DNS header to confirm valid output
              if (!isDhcp && serverAddresses.length === 0 && !/DNS/i.test(stdout)) {
                return null
              }
              return { interfaceAlias: alias, isDhcp, serverAddresses }
            } catch {
              return null
            }
          })
        )
        const valid = netshResults.filter((r): r is SavedAdapterDns => r !== null)
        if (valid.length === adapters.length) {
          return valid
        }
      } catch {}
    }

    try {
      const encodedAdapters = Buffer.from(JSON.stringify(adapters), 'utf8').toString('base64')
      const psScript = `
        $names = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${encodedAdapters}')) | ConvertFrom-Json
        $results = @()
        foreach ($name in @($names)) {
          try {
            $adapter = Get-NetAdapter -Name $name -ErrorAction SilentlyContinue
            $dns = Get-DnsClientServerAddress -InterfaceAlias $name -AddressFamily IPv4 -ErrorAction SilentlyContinue
            $addrs = @()
            if ($dns -and $dns.ServerAddresses) { $addrs = @($dns.ServerAddresses) }
            $isDhcp = $true
            if ($adapter -and $adapter.InterfaceGuid) {
              $regPath = "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces\\$($adapter.InterfaceGuid)"
              $ns = (Get-ItemProperty -Path $regPath -Name NameServer -ErrorAction SilentlyContinue).NameServer
              if ($ns -and $ns.Trim().Length -gt 0) { $isDhcp = $false }
            }
            $results += [PSCustomObject]@{
              interfaceAlias = [string]$name
              isDhcp = [bool]$isDhcp
              serverAddresses = @($addrs)
            }
          } catch {}
        }
        ConvertTo-Json -InputObject @($results) -Compress -Depth 4
      `
      const stdout = await runPowerShell(psScript, 8000)
      if (!stdout) return []
      const parsed = JSON.parse(stdout) as unknown
      const arr = Array.isArray(parsed) ? parsed : [parsed]
      return arr
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map(item => ({
          interfaceAlias: String(item.interfaceAlias || ''),
          isDhcp: Boolean(item.isDhcp),
          serverAddresses: Array.isArray(item.serverAddresses)
            ? item.serverAddresses.map(String).filter(Boolean)
            : []
        }))
        .filter(item => item.interfaceAlias.length > 0)
    } catch {
      return []
    }
  }

  public async flushDns(): Promise<void> {
    if (process.env.VITEST || process.env.NODE_ENV === 'test') {
      return
    }
    await Promise.all([
      execFileAsync('ipconfig.exe', ['/flushdns'], { timeout: 5000 }).catch(() => {}),
      execFileAsync('nbtstat.exe', ['-R'], { timeout: 5000 }).catch(() => {})
    ])
  }

  public resolveActiveServerTarget(): { host: string; port: number } {
    try {
      const active = ProfileService.getInstance().getActiveProfile()
      if (active && active.path && fs.existsSync(active.path)) {
        const cfg = JSON.parse(fs.readFileSync(active.path, 'utf-8')) as { outbounds?: Array<Record<string, unknown>> }
        if (Array.isArray(cfg.outbounds)) {
          const proxy = cfg.outbounds.find(o => o && typeof o.server === 'string' && o.server.trim().length > 0)
          if (proxy && typeof proxy.server === 'string') {
            const port = typeof proxy.server_port === 'number' && proxy.server_port > 0 ? proxy.server_port : 443
            return { host: proxy.server.trim(), port }
          }
        }
      }
    } catch {}
    return { host: DEFAULT_PING_TARGET, port: 443 }
  }

  public async testLatency(targetHost?: string, targetPort?: number): Promise<{ latencyMs: number | null; error?: string }> {
    const resolved = (!targetHost || !targetPort) ? this.resolveActiveServerTarget() : { host: targetHost, port: targetPort }
    const host = targetHost || resolved.host
    const port = targetPort || resolved.port
    const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1'

    // Ensure a brief stabilization delay (550ms) before the first latency test ping after tunnel start
    if (this.lastTunnelStartTime > 0) {
      const startTime = this.lastTunnelStartTime
      this.lastTunnelStartTime = 0
      const elapsed = Date.now() - startTime
      const convergenceDelay = 550
      if (elapsed < convergenceDelay) {
        await new Promise(resolve => setTimeout(resolve, convergenceDelay - elapsed))
      }
    }

    // 1. Try multi-sample physical ICMP ping via Windows ping.exe (2 packets, 1200ms timeout)
    try {
      const { stdout } = await execFileAsync('ping.exe', ['-n', '2', '-w', '1200', host], { timeout: 3000 })
      const minValidMs = isLoopback ? 1 : 3

      // Summary line (EN/RU)
      const avgMatch = stdout.match(/(?:Average|Среднее)\s*=\s*(\d+)\s*(?:ms|мс)?/i)
      if (avgMatch && avgMatch[1]) {
        const avgVal = parseInt(avgMatch[1], 10)
        if (!isNaN(avgVal) && avgVal >= minValidMs) {
          return { latencyMs: avgVal }
        }
      }

      // Individual reply lines (EN/RU UTF-8)
      const matches = Array.from(stdout.matchAll(/(?:time|время)[=<](\d+)\s*(?:ms|мс)?/gi))
      if (matches.length > 0) {
        const values = matches
          .map(m => parseInt(m[1], 10))
          .filter(v => !isNaN(v) && v >= minValidMs)
        if (values.length > 0) {
          const avg = Math.round(values.reduce((acc, v) => acc + v, 0) / values.length)
          return { latencyMs: avg }
        }
      }

      // Locale/codepage-agnostic fallback for Windows OEM CP866 mojibake
      const ttlAnchoredMatches = Array.from(stdout.matchAll(/[=<](\d+)[^\r\n=\s]*\s+TTL=\d+/gi))
      if (ttlAnchoredMatches.length > 0) {
        const values = ttlAnchoredMatches
          .map(m => parseInt(m[1], 10))
          .filter(v => !isNaN(v) && v >= minValidMs)
        if (values.length > 0) {
          const avg = Math.round(values.reduce((acc, v) => acc + v, 0) / values.length)
          return { latencyMs: avg }
        }
      }
    } catch {}

    // 2. Fallback to raw TCP socket handshake measurement
    const sampleTcpLatency = (): Promise<number> => {
      return new Promise<number>((resolve, reject) => {
        const startTime = Date.now()
        const socket = net.createConnection({ host, port, timeout: 1500 }, () => {
          const latency = Date.now() - startTime
          socket.destroy()
          resolve(latency)
        })

        socket.on('timeout', () => {
          socket.destroy()
          reject(new Error('Таймаут соединения'))
        })

        socket.on('error', (err) => {
          socket.destroy()
          reject(err)
        })
      })
    }

    try {
      const tcpLatency = await sampleTcpLatency()
      return { latencyMs: Math.max(3, tcpLatency) }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      return { latencyMs: null, error: message }
    }
  }
}
