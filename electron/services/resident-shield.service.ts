import {
  execFileAsync,
  execFileSyncSafe,
  runPowerShell,
  encodePowerShellCommand,
  setRegistryDword,
  isValidWindowsTimezoneId
} from '../utils/exec'
import { NetworkService } from './network.service'
import { LogService } from './log.service'
import { ZapretService } from './zapret.service'
import {
  loadResidentState,
  updateResidentState,
  clearResidentState,
  type SavedAdapterDns
} from './resident-state'
import { AMSTERDAM_TIMEZONE, FALLBACK_TIMEZONE } from '../../shared/constants'
import { formatTimezoneShort } from '../../shared/timezones'

export class ResidentShieldService {
  private static instance: ResidentShieldService
  private originalTimezone: string | null = null
  private residentActive = false
  private savedDnsByAdapter: SavedAdapterDns[] = []

  private constructor() {}

  public static getInstance(): ResidentShieldService {
    if (!ResidentShieldService.instance) {
      ResidentShieldService.instance = new ResidentShieldService()
    }
    return ResidentShieldService.instance
  }

  public isResidentActive(): boolean {
    if (this.residentActive) return true
    const persisted = loadResidentState()
    return Boolean(persisted?.residentActive)
  }

  // ============================================================
  // Timezone Management (tzutil.exe / PowerShell fallback)
  // ============================================================
  public async getSystemTimezone(): Promise<string> {
    try {
      const { stdout } = await execFileAsync('tzutil.exe', ['/g'], { timeout: 5000 })
      return stdout.trim()
    } catch {
      return 'Unknown'
    }
  }

  public async setSystemTimezone(zoneId: string): Promise<boolean> {
    const logService = LogService.getInstance()
    const cleanZone = (zoneId || '').trim()
    if (!isValidWindowsTimezoneId(cleanZone)) {
      logService.addLog(`Отклонён некорректный идентификатор часового пояса: "${zoneId}"`, 'warn')
      return false
    }

    try {
      await execFileAsync('tzutil.exe', ['/s', cleanZone], { timeout: 5000 })
      logService.addLog(`Часовой пояс изменён: ${formatTimezoneShort(cleanZone)}.`, 'success', 'security')
      return true
    } catch (err: unknown) {
      try {
        const zoneB64 = Buffer.from(cleanZone, 'utf8').toString('base64')
        await runPowerShell(
          `$tz = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${zoneB64}')); Set-TimeZone -Id $tz`,
          8000
        )
        logService.addLog(`Часовой пояс изменён: ${formatTimezoneShort(cleanZone)}.`, 'success', 'security')
        return true
      } catch (psErr: unknown) {
        const msg = psErr instanceof Error ? psErr.message : (err instanceof Error ? err.message : String(err))
        logService.addLog(`Не удалось изменить часовой пояс: ${msg}`, 'warn')
        return false
      }
    }
  }

  // ============================================================
  // Geolocation Service (lfsvc) & Windows Location Privacy
  // ============================================================
  public async getLfsvcStatus(): Promise<'Running' | 'Stopped' | 'Stopping' | 'Starting' | 'Unknown'> {
    try {
      const { stdout } = await execFileAsync('sc.exe', ['query', 'lfsvc'], { timeout: 5000 })
      const upper = stdout.toUpperCase()
      if (upper.includes('RUNNING')) return 'Running'
      if (upper.includes('STOPPED')) return 'Stopped'
      if (upper.includes('STOP_PENDING')) return 'Stopping'
      if (upper.includes('START_PENDING')) return 'Starting'
      return 'Unknown'
    } catch {
      return 'Stopped'
    }
  }

  public async stopLfsvc(): Promise<boolean> {
    const logService = LogService.getInstance()
    logService.writeTechnicalLog('Disabling Windows geolocation service (lfsvc) and ConsentStore...', 'info', 'security')
    try {
      await Promise.all([
        execFileAsync('reg.exe', [
          'add',
          'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\location',
          '/v', 'Value',
          '/t', 'REG_SZ',
          '/d', 'Deny',
          '/f'
        ], { timeout: 5000 }).catch(() => {}),
        execFileAsync('reg.exe', [
          'add',
          'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\location',
          '/v', 'Value',
          '/t', 'REG_SZ',
          '/d', 'Deny',
          '/f'
        ], { timeout: 5000 }).catch(() => {}),
        execFileAsync('sc.exe', ['config', 'lfsvc', 'start=', 'disabled'], { timeout: 5000 }).catch(() =>
          runPowerShell('Set-Service -Name lfsvc -StartupType Disabled -ErrorAction SilentlyContinue', 8000).catch(() => {})
        ),
        execFileAsync('sc.exe', ['stop', 'lfsvc'], { timeout: 5000 }).catch(() =>
          runPowerShell('Stop-Service -Name lfsvc -Force -ErrorAction SilentlyContinue', 8000).catch(() => {})
        )
      ])

      logService.addLog('Геолокация Windows отключена.', 'success', 'security')
      return true
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      logService.addLog(`Не удалось отключить геолокацию: ${msg}`, 'warn')
      return false
    }
  }

  public async startLfsvc(): Promise<boolean> {
    const logService = LogService.getInstance()
    logService.writeTechnicalLog('Restoring Windows geolocation service (lfsvc)...', 'info', 'security')
    try {
      await Promise.all([
        execFileAsync('reg.exe', [
          'add',
          'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\location',
          '/v', 'Value',
          '/t', 'REG_SZ',
          '/d', 'Allow',
          '/f'
        ], { timeout: 5000 }).catch(() => {}),
        execFileAsync('reg.exe', [
          'add',
          'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\location',
          '/v', 'Value',
          '/t', 'REG_SZ',
          '/d', 'Allow',
          '/f'
        ], { timeout: 5000 }).catch(() => {}),
        (async () => {
          try {
            await execFileAsync('sc.exe', ['config', 'lfsvc', 'start=', 'demand'], { timeout: 5000 })
          } catch {
            await runPowerShell('Set-Service -Name lfsvc -StartupType Manual -ErrorAction SilentlyContinue', 8000).catch(() => {})
          }
          await execFileAsync('sc.exe', ['start', 'lfsvc'], { timeout: 5000 }).catch(() => {})
        })()
      ])

      logService.addLog('Геолокация Windows восстановлена.', 'success', 'security')
      return true
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      logService.addLog(`Не удалось восстановить геолокацию: ${msg}`, 'warn')
      return false
    }
  }

  // ============================================================
  // Dynamic Physical Adapter Discovery & Anti-Leak Lockdown
  // ============================================================
  private async applyAdapterDnsLockdown(adapters: string[]): Promise<void> {
    if (!adapters.length) return

    const asciiAdapters = adapters.filter(name => /^[\x20-\x7E]+$/.test(name))
    const fallbackAdapters = adapters.filter(name => !/^[\x20-\x7E]+$/.test(name))

    // Fast path: native netsh (~80ms total, avoids 1.5s PowerShell CIM cold start & 5s NDIS IPv6 NIC flap)
    await Promise.all(
      asciiAdapters.map(async (alias) => {
        try {
          await execFileAsync(
            'netsh.exe',
            ['interface', 'ipv4', 'set', 'dnsservers', `name=${alias}`, 'source=static', 'address=8.8.8.8', 'validate=no'],
            { timeout: 5000 }
          )
          await execFileAsync(
            'netsh.exe',
            ['interface', 'ipv4', 'add', 'dnsservers', `name=${alias}`, 'address=1.1.1.1', 'index=2', 'validate=no'],
            { timeout: 5000 }
          ).catch(() => {})
        } catch {
          fallbackAdapters.push(alias)
        }
      })
    )

    if (fallbackAdapters.length > 0) {
      const adaptersB64 = Buffer.from(JSON.stringify(fallbackAdapters), 'utf8').toString('base64')
      const psScript = `
        $names = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${adaptersB64}')) | ConvertFrom-Json
        foreach ($name in @($names)) {
          Set-DnsClientServerAddress -InterfaceAlias $name -ServerAddresses @('8.8.8.8','1.1.1.1') -ErrorAction SilentlyContinue
        }
      `
      try {
        await runPowerShell(psScript, 15000)
      } catch {}
    }
  }

  public async applyAntiLeakLockdown(): Promise<void> {
    const logService = LogService.getInstance()
    const networkService = NetworkService.getInstance()
    logService.writeTechnicalLog('Applying DNS anti-leak lockdown and IPv6 isolation...', 'info', 'security')

    // Run registry anti-leak flags (SMHNR + DisableParallelAandAAAA) in parallel with adapter DNS lockdown
    const registryTask = Promise.all([
      setRegistryDword('HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient', 'DisableSmartNameResolution', 1),
      setRegistryDword('HKLM\\SYSTEM\\CurrentControlSet\\Services\\Dnscache\\Parameters', 'DisableParallelAandAAAA', 1)
    ])

    const adapters = await networkService.getPhysicalAdapters()
    if (adapters.length > 0) {
      // Save user's original DNS configuration (DHCP vs static) BEFORE modifying adapters
      try {
        const dnsSnapshot = await networkService.getAdapterDnsConfigs(adapters)
        if (dnsSnapshot.length > 0) {
          this.savedDnsByAdapter = dnsSnapshot
          updateResidentState({ savedDnsByAdapter: dnsSnapshot })
        }
      } catch {}

      await this.applyAdapterDnsLockdown(adapters)
    }

    await registryTask
    await networkService.flushDns()
    logService.addLog('Защита от утечек DNS включена.', 'success', 'security')
    logService.writeTechnicalLog(`DNS anti-leak applied to adapters: [${adapters.join(', ')}]`, 'info', 'security')
  }

  private buildRestoreNetworkScript(adapters: string[], savedDns: SavedAdapterDns[]): string {
    const savedMap = new Map<string, SavedAdapterDns>()
    for (const entry of savedDns) {
      savedMap.set(entry.interfaceAlias, entry)
    }

    const restorePlan = adapters.map(alias => {
      const saved = savedMap.get(alias)
      return {
        alias,
        isDhcp: saved ? saved.isDhcp : true,
        servers: saved && !saved.isDhcp ? saved.serverAddresses : []
      }
    })

    const planB64 = Buffer.from(JSON.stringify(restorePlan), 'utf8').toString('base64')
    return `
      $items = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${planB64}')) | ConvertFrom-Json
      foreach ($item in @($items)) {
        if (-not $item.isDhcp -and $item.servers -and $item.servers.Count -gt 0) {
          Set-DnsClientServerAddress -InterfaceAlias $item.alias -ServerAddresses @($item.servers) -ErrorAction SilentlyContinue
        } else {
          Set-DnsClientServerAddress -InterfaceAlias $item.alias -ResetServerAddresses -ErrorAction SilentlyContinue
        }
        Set-NetIPInterface -InterfaceAlias $item.alias -AddressFamily IPv4 -AutomaticMetric Enabled -ErrorAction SilentlyContinue
      }
    `
  }

  public async restoreRegularNetwork(savedDnsOverride?: SavedAdapterDns[]): Promise<void> {
    const logService = LogService.getInstance()
    const networkService = NetworkService.getInstance()
    logService.writeTechnicalLog('Restoring regular DNS and network adapter settings...', 'info', 'security')

    const registryTask = Promise.all([
      setRegistryDword('HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient', 'DisableSmartNameResolution', 0),
      setRegistryDword('HKLM\\SYSTEM\\CurrentControlSet\\Services\\Dnscache\\Parameters', 'DisableParallelAandAAAA', 0)
    ])

    const adapters = await networkService.getPhysicalAdapters()
    const persisted = loadResidentState()
    const savedDns = savedDnsOverride || (this.savedDnsByAdapter.length > 0 ? this.savedDnsByAdapter : (persisted?.savedDnsByAdapter || []))

    if (adapters.length > 0) {
      const savedMap = new Map<string, SavedAdapterDns>()
      for (const entry of savedDns) {
        savedMap.set(entry.interfaceAlias, entry)
      }

      const asciiAdapters = adapters.filter(name => /^[\x20-\x7E]+$/.test(name))
      const fallbackAdapters = adapters.filter(name => !/^[\x20-\x7E]+$/.test(name))

      await Promise.all(
        asciiAdapters.map(async (alias) => {
          const saved = savedMap.get(alias)
          try {
            if (saved && !saved.isDhcp && saved.serverAddresses.length > 0) {
              await execFileAsync(
                'netsh.exe',
                ['interface', 'ipv4', 'set', 'dnsservers', `name=${alias}`, 'source=static', `address=${saved.serverAddresses[0]}`, 'validate=no'],
                { timeout: 5000 }
              )
              for (let i = 1; i < saved.serverAddresses.length; i++) {
                await execFileAsync(
                  'netsh.exe',
                  ['interface', 'ipv4', 'add', 'dnsservers', `name=${alias}`, `address=${saved.serverAddresses[i]}`, `index=${i + 1}`, 'validate=no'],
                  { timeout: 5000 }
                ).catch(() => {})
              }
            } else {
              await execFileAsync(
                'netsh.exe',
                ['interface', 'ipv4', 'set', 'dnsservers', `name=${alias}`, 'source=dhcp'],
                { timeout: 5000 }
              )
            }
          } catch {
            fallbackAdapters.push(alias)
          }
        })
      )

      if (fallbackAdapters.length > 0) {
        const psScript = this.buildRestoreNetworkScript(fallbackAdapters, savedDns)
        try {
          await runPowerShell(psScript, 15000)
        } catch {}
      }
    }

    await registryTask
    await networkService.flushDns()
    this.savedDnsByAdapter = []
    logService.addLog('Сетевые настройки и DNS возвращены в обычный режим.', 'success', 'security')
  }

  // ============================================================
  // Full Protection Orchestration (Home)
  // ============================================================
  public async enableResidentMode(targetFakeZone = AMSTERDAM_TIMEZONE, fallbackRealZone?: string): Promise<void> {
    const logService = LogService.getInstance()
    logService.writeTechnicalLog(`Enabling protection mode (target=${targetFakeZone})`, 'info', 'security')

    const currentTz = await this.getSystemTimezone()
    if (currentTz && currentTz !== 'Unknown' && currentTz !== targetFakeZone) {
      this.originalTimezone = currentTz
    } else if (fallbackRealZone && isValidWindowsTimezoneId(fallbackRealZone)) {
      this.originalTimezone = fallbackRealZone
    }

    this.residentActive = true
    updateResidentState({
      residentActive: true,
      savedRealZone: this.originalTimezone || fallbackRealZone || FALLBACK_TIMEZONE
    })

    await Promise.all([
      currentTz !== targetFakeZone ? this.setSystemTimezone(targetFakeZone) : Promise.resolve(true),
      this.stopLfsvc(),
      this.applyAntiLeakLockdown()
    ])
  }

  public async disableResidentMode(targetRealZone?: string): Promise<void> {
    const logService = LogService.getInstance()
    logService.writeTechnicalLog('Disabling protection mode...', 'info', 'security')

    const persisted = loadResidentState()
    const candidateZones = [persisted?.savedRealZone, this.originalTimezone, targetRealZone, FALLBACK_TIMEZONE]
    const restoreTz = candidateZones.find(z => z && isValidWindowsTimezoneId(z)) || FALLBACK_TIMEZONE
    const currentTz = await this.getSystemTimezone()

    await Promise.all([
      currentTz !== restoreTz ? this.setSystemTimezone(restoreTz) : Promise.resolve(true),
      this.startLfsvc(),
      this.restoreRegularNetwork(persisted?.savedDnsByAdapter)
    ])

    this.residentActive = false
    this.originalTimezone = null
    clearResidentState()
    logService.addLog('Защита отключена: реальный часовой пояс и геолокация восстановлены.', 'success', 'security')
  }

  /**
   * Idempotent synchronous fail-safe rollback for crashes, SIGINT/SIGTERM, or forced quit.
   * Only runs network/timezone/registry rollback if a session was actually active.
   */
  public syncEmergencyCleanup(realZone?: string, force = false): void {
    const persisted = loadResidentState()
    const wasResidentActive = force || this.residentActive || Boolean(persisted?.residentActive)
    const savedPid = persisted?.singboxPid
    const wasZapretActive = Boolean(persisted?.wasZapretActive)

    // 1. Always terminate active sing-box process if tracked (filter by IMAGENAME + PID to prevent PID-reuse kills)
    if (savedPid) {
      try {
        execFileSyncSafe(
          'taskkill.exe',
          ['/F', '/FI', 'IMAGENAME eq sing-box.exe', '/FI', `PID eq ${savedPid}`, '/T'],
          3000
        )
      } catch {}
    } else if (wasResidentActive) {
      try {
        execFileSyncSafe('taskkill.exe', ['/F', '/IM', 'sing-box.exe', '/T'], 3000)
      } catch {}
    }

    // 2. Roll back Resident Shield changes ONLY if Resident Shield was actually active
    if (wasResidentActive) {
      const tzCandidates = [persisted?.savedRealZone, this.originalTimezone, realZone, FALLBACK_TIMEZONE]
      const targetTz = tzCandidates.find(z => z && isValidWindowsTimezoneId(z)) || FALLBACK_TIMEZONE

      try {
        execFileSyncSafe('tzutil.exe', ['/s', targetTz], 3000)
      } catch {}

      try {
        execFileSyncSafe('sc.exe', ['config', 'lfsvc', 'start=', 'demand'], 3000)
        execFileSyncSafe('sc.exe', ['start', 'lfsvc'], 3000)
      } catch {}

      // Restore BOTH HKCU and HKLM location consent
      try {
        execFileSyncSafe('reg.exe', [
          'add',
          'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\location',
          '/v', 'Value', '/t', 'REG_SZ', '/d', 'Allow', '/f'
        ], 3000)
      } catch {}
      try {
        execFileSyncSafe('reg.exe', [
          'add',
          'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\location',
          '/v', 'Value', '/t', 'REG_SZ', '/d', 'Allow', '/f'
        ], 3000)
      } catch {}

      // Restore DNS anti-leak registry tweaks
      try {
        execFileSyncSafe('reg.exe', [
          'add',
          'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient',
          '/v', 'DisableSmartNameResolution', '/t', 'REG_DWORD', '/d', '0', '/f'
        ], 3000)
      } catch {}
      try {
        execFileSyncSafe('reg.exe', [
          'add',
          'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Dnscache\\Parameters',
          '/v', 'DisableParallelAandAAAA', '/t', 'REG_DWORD', '/d', '0', '/f'
        ], 3000)
      } catch {}

      // Restore DNS & IPv6 on physical adapters (respecting saved static DNS if present;
      // if no snapshot was captured, dynamically discover active physical adapters in PowerShell so Cyrillic/custom names are never missed)
      try {
        const savedDns = this.savedDnsByAdapter.length > 0
          ? this.savedDnsByAdapter
          : (persisted?.savedDnsByAdapter || [])
        const psScript = savedDns.length > 0
          ? `$ProgressPreference = 'SilentlyContinue'\n${this.buildRestoreNetworkScript(savedDns.map(d => d.interfaceAlias), savedDns)}`
          : `
            $ProgressPreference = 'SilentlyContinue'
            $phys = @(Get-NetAdapter -Physical -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Up' } | Select-Object -ExpandProperty Name)
            if ($phys.Count -eq 0) {
              $phys = @(Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object {
                $_.Status -eq 'Up' -and
                $_.InterfaceDescription -notmatch 'sing-?box|Wintun|TAP|Virtual|Hyper-V|Tailscale|WireGuard|ZeroTier|Outline|HotspotShield|Loopback|Radmin|Hamachi' -and
                $_.Name -notmatch 'sing-?box|Wintun|TAP|Virtual|Hyper-V|vEthernet|Tailscale|WireGuard|ZeroTier|Outline|HotspotShield|Loopback|Radmin|Hamachi'
              } | Select-Object -ExpandProperty Name)
            }
            if ($phys.Count -eq 0) { $phys = @('Ethernet', 'Ethernet 2', 'Wi-Fi') }
            foreach ($alias in $phys) {
              Set-DnsClientServerAddress -InterfaceAlias $alias -ResetServerAddresses -ErrorAction SilentlyContinue
              Enable-NetAdapterBinding -Name $alias -ComponentID ms_tcpip6 -ErrorAction SilentlyContinue
              Set-NetIPInterface -InterfaceAlias $alias -AddressFamily IPv4 -AutomaticMetric Enabled -ErrorAction SilentlyContinue
              Set-NetIPInterface -InterfaceAlias $alias -AddressFamily IPv6 -AutomaticMetric Enabled -ErrorAction SilentlyContinue
            }
          `
        const encoded = encodePowerShellCommand(psScript)
        execFileSyncSafe('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], 6000)
      } catch {}

      try {
        execFileSyncSafe('ipconfig.exe', ['/flushdns'], 3000)
      } catch {}
    }

    // 3. Resume Zapret if it was suspended
    if (wasZapretActive || wasResidentActive) {
      try {
        ZapretService.getInstance().syncEmergencyResume()
      } catch {}
    }

    this.residentActive = false
    this.savedDnsByAdapter = []
    clearResidentState()
  }
}
