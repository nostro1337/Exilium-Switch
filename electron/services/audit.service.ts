import os from 'node:os'
import net from 'node:net'
import fs from 'node:fs'
import path from 'node:path'
import { execFileAsync, runPowerShell } from '../utils/exec'
import { LogService } from './log.service'
import { ProfileService } from './profile.service'
import { SingBoxService } from './singbox.service'
import { SettingsService } from './settings.service'
import { ResidentShieldService } from './resident-shield.service'
import { NetworkService } from './network.service'
import { StateMachine } from '../core/state-machine'
import { formatTimezoneShort } from '../../shared/timezones'
import { formatProfileCompactName } from '../../shared/profile-display'
import type {
  AuditDiagnosisResult,
  AutoFixItemResult,
  AutoFixResult,
  DeviceCheckItem,
  DeviceFixId
} from '../../shared/types'

const HOME_DHCP_SUFFIXES = new Set([
  'localdomain',
  'home',
  'lan',
  'local',
  'home.arpa',
  'fritz.box',
  'router',
  'routerlogin.net',
  'dlinkrouter',
  'asusrouter',
  'tplinklogin.net'
])

const CONFLICTING_VPN_PROCESSES = [
  'openvpn',
  'wireguard',
  'nekoray',
  'nekobox',
  'v2rayn',
  'hiddify',
  'clash',
  'mihomo',
  'amnezia',
  'amneziavpn',
  'outline',
  'radmin',
  'tailscaled'
]

interface RawPsAudit {
  Hostname?: string
  CurrentUser?: string
  IsAdmin?: boolean
  DomainJoined?: boolean
  DomainName?: string
  DomainControllers?: Array<{ Name?: string; IP?: string }>
  DefaultGateway?: string
  IpAddress?: string
  DnsServers?: string[] | string
  DnsSuffixes?: string[] | string
  ProxyEnable?: number | boolean
  ProxyServer?: string
  TimezoneId?: string
  LfsvcState?: string
  W32TimeState?: string
  FirewallRuleExists?: boolean
  ConflictingProcesses?: string[] | string
  OrphanSingbox?: boolean
}

export class AuditService {
  private static instance: AuditService

  private constructor() {}

  public static getInstance(): AuditService {
    if (!AuditService.instance) {
      AuditService.instance = new AuditService()
    }
    return AuditService.instance
  }

  private hasCorporateSuffix(suffixes: string[]): boolean {
    return suffixes.some((raw) => {
      const normalized = raw.trim().toLowerCase().replace(/^\.+|\.+$/g, '')
      if (!normalized) return false
      return !HOME_DHCP_SUFFIXES.has(normalized)
    })
  }

  public async performAudit(): Promise<AuditDiagnosisResult> {
    const logService = LogService.getInstance()
    const profileService = ProfileService.getInstance()
    const singboxService = SingBoxService.getInstance()
    const networkService = NetworkService.getInstance()
    const settingsService = SettingsService.getInstance()

    const settings = settingsService.loadSettings()
    const activeProfile = profileService.getActiveProfile()
    const serverTarget = networkService.resolveActiveServerTarget()
    const vpnRunning = await singboxService.isRunning(false)

    const result: AuditDiagnosisResult = {
      hostname: os.hostname(),
      currentUser: process.env.USERNAME ? `${process.env.USERDOMAIN || ''}\\${process.env.USERNAME}` : 'User',
      isAdministrator: false,
      domainJoined: false,
      domainName: 'WORKGROUP',
      domainControllers: [],
      dnsServers: [],
      dnsSuffixes: [],
      defaultGateway: '',
      ipAddress: '',
      vpsReachable: false,
      vpsLatencyMs: -1,
      recommendedMode: 'home',
      recommendationReason: '',
      checks: [],
      readyCount: 0,
      totalCount: 0,
      fixableCount: 0
    }

    // 1. Test active profile server reachability & TCP handshake latency
    try {
      const startTime = Date.now()
      await new Promise<void>((resolve, reject) => {
        const socket = net.createConnection(
          { host: serverTarget.host, port: serverTarget.port, timeout: 2500 },
          () => {
            result.vpsReachable = true
            result.vpsLatencyMs = Date.now() - startTime
            socket.end()
            resolve()
          }
        )
        socket.on('timeout', () => {
          socket.destroy()
          reject(new Error('timeout'))
        })
        socket.on('error', (err) => {
          reject(err)
        })
      })
    } catch {}

    // 2. Single UTF-8 PowerShell diagnostic snapshot (OS-locale agnostic via InterfaceIndex)
    const binary = singboxService.getBinaryPath()
    const expectedExeB64 = binary ? Buffer.from(binary.exePath, 'utf8').toString('base64') : ''
    let psData: RawPsAudit = {}
    try {
      const psScript = `
        $cs = Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue;
        $principal = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent();
        $isAdmin = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);

        $defaultRoute = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric, InterfaceMetric | Select-Object -First 1;
        $gw = if ($defaultRoute) { $defaultRoute.NextHop } else { '' };
        $ifIdx = if ($defaultRoute) { $defaultRoute.InterfaceIndex } else { $null };

        $ipObj = $null;
        if ($null -ne $ifIdx) {
          $ipObj = Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $ifIdx -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '169.254.*' -and $_.IPAddress -ne '127.0.0.1' } | Select-Object -First 1;
        }
        if (-not $ipObj) {
          $ipObj = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '169.254.*' -and $_.IPAddress -ne '127.0.0.1' -and $_.InterfaceAlias -notmatch 'Loopback|sing-?box|Wintun' } | Select-Object -First 1;
        }

        $dnsList = @();
        if ($null -ne $ifIdx) {
          $dnsObj = Get-DnsClientServerAddress -AddressFamily 2 -InterfaceIndex $ifIdx -ErrorAction SilentlyContinue;
          if ($dnsObj -and $dnsObj.ServerAddresses) { $dnsList = @($dnsObj.ServerAddresses) }
        }
        if ($dnsList.Count -eq 0) {
          $dnsAll = Get-DnsClientServerAddress -AddressFamily 2 -ErrorAction SilentlyContinue;
          if ($dnsAll) { $dnsList = @($dnsAll.ServerAddresses | Where-Object { $_ } | Select-Object -Unique) }
        }

        $suffixes = (Get-DnsClientGlobalSetting -ErrorAction SilentlyContinue).SuffixSearchList;
        $inetSettings = Get-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings' -ErrorAction SilentlyContinue;
        $proxyEnable = if ($inetSettings -and $null -ne $inetSettings.ProxyEnable) { [int]$inetSettings.ProxyEnable } else { 0 };
        $proxyServer = if ($inetSettings -and $inetSettings.ProxyServer) { [string]$inetSettings.ProxyServer } else { '' };

        $tzId = try { (Get-TimeZone -ErrorAction SilentlyContinue).Id } catch { '' };
        $lfsvc = Get-Service -Name 'lfsvc' -ErrorAction SilentlyContinue;
        $lfsvcState = if ($lfsvc) { "$($lfsvc.Status)" } else { 'Missing' };

        $w32 = Get-Service -Name 'W32Time' -ErrorAction SilentlyContinue;
        $w32State = if ($w32) { "$($w32.Status)" } else { 'Missing' };

        $expectedExe = if ('${expectedExeB64}') { [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${expectedExeB64}')) } else { '' };
        $fwRules = @(Get-NetFirewallRule -DisplayName 'Exilium Switch VPN Core' -ErrorAction SilentlyContinue);
        $fwExists = $false;
        if ($fwRules.Count -gt 0) {
          if (-not $expectedExe) {
            $fwExists = $true;
          } else {
            foreach ($r in $fwRules) {
              $af = Get-NetFirewallApplicationFilter -AssociatedNetFirewallRule $r -ErrorAction SilentlyContinue;
              if ($af -and $af.Program -and ($af.Program -ieq $expectedExe)) {
                $fwExists = $true;
                break;
              }
            }
          }
        }

        $procs = @(Get-Process -ErrorAction SilentlyContinue | Select-Object -ExpandProperty ProcessName);
        $hasSingbox = ($procs -contains 'sing-box');

        $dcList = @();
        if ($cs.PartOfDomain) {
          try {
            $dom = [System.DirectoryServices.ActiveDirectory.Domain]::GetCurrentDomain();
            foreach ($dc in $dom.DomainControllers) {
              $dcIp = '';
              try { $dcIp = ([System.Net.Dns]::GetHostAddresses($dc.Name) | Where-Object { $_.AddressFamily -eq 'InterNetwork' } | Select-Object -First 1).IPAddressToString } catch {}
              $dcList += @{ Name = $dc.Name; IP = $dcIp };
            }
          } catch {}
        }

        [PSCustomObject]@{
          Hostname = $env:COMPUTERNAME;
          CurrentUser = "$env:USERDOMAIN\\$env:USERNAME";
          IsAdmin = [bool]$isAdmin;
          DomainJoined = [bool]$cs.PartOfDomain;
          DomainName = if ($cs.PartOfDomain) { $cs.Domain } else { $cs.Workgroup };
          DomainControllers = $dcList;
          DefaultGateway = $gw;
          IpAddress = if ($ipObj) { $ipObj.IPAddress } else { '' };
          DnsServers = @($dnsList | Where-Object { $_ } | Select-Object -Unique);
          DnsSuffixes = @($suffixes | Where-Object { $_ });
          ProxyEnable = $proxyEnable;
          ProxyServer = $proxyServer;
          TimezoneId = $tzId;
          LfsvcState = $lfsvcState;
          W32TimeState = $w32State;
          FirewallRuleExists = $fwExists;
          ConflictingProcesses = @($procs | Where-Object { $_ -match '^(openvpn|wireguard|nekoray|nekobox|v2rayn|hiddify|clash|mihomo|amnezia|amneziavpn|outline|radmin|tailscaled)$' } | Select-Object -Unique);
          OrphanSingbox = [bool]$hasSingbox;
        } | ConvertTo-Json -Compress
      `
      const stdout = await runPowerShell(psScript, 10000)
      if (stdout) {
        const parsed = JSON.parse(stdout) as RawPsAudit
        psData = parsed
        result.hostname = (typeof parsed.Hostname === 'string' && parsed.Hostname) ? parsed.Hostname : result.hostname
        result.currentUser = (typeof parsed.CurrentUser === 'string' && parsed.CurrentUser) ? parsed.CurrentUser : result.currentUser
        result.isAdministrator = Boolean(parsed.IsAdmin)
        result.domainJoined = Boolean(parsed.DomainJoined)
        result.domainName = (typeof parsed.DomainName === 'string' && parsed.DomainName) ? parsed.DomainName : result.domainName
        result.defaultGateway = typeof parsed.DefaultGateway === 'string' ? parsed.DefaultGateway : ''
        result.ipAddress = typeof parsed.IpAddress === 'string' ? parsed.IpAddress : ''
        result.dnsServers = Array.isArray(parsed.DnsServers)
          ? parsed.DnsServers.map(String)
          : (parsed.DnsServers ? [String(parsed.DnsServers)] : [])
        result.dnsSuffixes = Array.isArray(parsed.DnsSuffixes)
          ? parsed.DnsSuffixes.map(String)
          : (parsed.DnsSuffixes ? [String(parsed.DnsSuffixes)] : [])
        result.domainControllers = Array.isArray(parsed.DomainControllers)
          ? parsed.DomainControllers.map((d) => ({ name: d.Name || '', ip: d.IP || '' }))
          : []
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      logService.addLog(`Диагностика устройства: часть проверок недоступна (${msg})`, 'warn')
    }

    // 3. Mode recommendation verdict (excludes home DHCP suffixes like .home/.lan/.local)
    const isCorporateNetwork =
      result.domainJoined ||
      result.domainControllers.length > 0 ||
      this.hasCorporateSuffix(result.dnsSuffixes)

    if (isCorporateNetwork) {
      result.recommendedMode = 'office'
      result.recommendationReason = result.domainJoined
        ? `Обнаружена корпоративная сеть (${result.domainName}). Рекомендуется режим «Офис», чтобы рабочие серверы и локальная сеть работали напрямую.`
        : 'Обнаружены корпоративные сетевые суффиксы. Рекомендуется режим «Офис» для стабильной работы внутренних ресурсов.'
    } else {
      result.recommendedMode = 'home'
      result.recommendationReason = 'Домашняя сеть без корпоративного домена. Рекомендуется режим «Дом» с полной защитой геолокации, DNS и часового пояса.'
    }

    // 4. Build 12 structured device readiness checks
    const checks: DeviceCheckItem[] = []

    // Check 1: Admin rights
    checks.push({
      id: 'admin-rights',
      title: 'Права администратора',
      status: result.isAdministrator ? 'ok' : 'fail',
      detail: result.isAdministrator
        ? 'Приложение запущено с необходимыми правами для работы сетевого туннеля.'
        : 'Перезапустите приложение от имени администратора — без этого туннель не сможет запуститься.'
    })

    // Check 2: Core binaries (sing-box.exe + libcronet.dll)
    const hasLibcronet = binary ? fs.existsSync(path.join(binary.dir, 'libcronet.dll')) : false
    checks.push({
      id: 'core-modules',
      title: 'Модули ядра VPN',
      status: binary ? (hasLibcronet ? 'ok' : 'warn') : 'fail',
      detail: !binary
        ? 'Не найден модуль sing-box. Переустановите приложение.'
        : hasLibcronet
        ? 'Все необходимые компоненты ядра на месте.'
        : 'Основной модуль найден, но отсутствует библиотека ускорения (libcronet.dll).'
    })

    // Check 3: Active profile & config validity
    let configNeedsMigration = false
    let configValid = false
    if (activeProfile && fs.existsSync(activeProfile.path)) {
      try {
        const raw = fs.readFileSync(activeProfile.path, 'utf-8')
        const json = JSON.parse(raw) as Record<string, unknown>
        configValid = Boolean(json && typeof json === 'object' && Array.isArray(json.outbounds))
        const dns = json.dns as { servers?: Array<{ type?: string }> } | undefined
        if (dns?.servers?.some((s) => s.type === 'fakeip')) {
          configNeedsMigration = true
        }
      } catch {
        configValid = false
      }
    }
    checks.push({
      id: 'active-profile',
      title: 'Профиль подключения',
      status: !activeProfile ? 'fail' : !configValid ? 'fail' : configNeedsMigration ? 'warn' : 'ok',
      detail: !activeProfile
        ? 'Профиль ещё не добавлен. Перейдите в «Профили» и добавьте ссылку или файл.'
        : !configValid
        ? `Файл профиля «${formatProfileCompactName(activeProfile.name)}» повреждён.`
        : configNeedsMigration
        ? `Профиль «${formatProfileCompactName(activeProfile.name)}» использует устаревший формат и требует обновления.`
        : `Выбран профиль «${formatProfileCompactName(activeProfile.name)}».`,
      ...(configNeedsMigration ? { fixId: 'migrate-config' as DeviceFixId, fixLabel: 'Обновить' } : {})
    })

    // Check 4: Network adapter & DNS health (detect stuck 127.0.0.1 DNS when VPN is OFF)
    const hasStuckLoopbackDns = !vpnRunning && result.dnsServers.includes('127.0.0.1')
    const hasNetwork = Boolean(result.ipAddress || result.defaultGateway)
    checks.push({
      id: 'network-dns',
      title: 'Сетевой адаптер и DNS',
      status: hasStuckLoopbackDns ? 'fail' : hasNetwork ? 'ok' : 'warn',
      detail: hasStuckLoopbackDns
        ? 'Обнаружен залипший локальный DNS (127.0.0.1) при выключенном VPN — интернет может не открываться.'
        : hasNetwork
        ? `Подключение активно (${result.ipAddress || 'IP получен'}${result.dnsServers.length ? `, DNS: ${result.dnsServers.slice(0, 2).join(', ')}` : ''}).`
        : 'Не удалось определить активный сетевой интерфейс.',
      ...(hasStuckLoopbackDns ? { fixId: 'restore-network' as DeviceFixId, fixLabel: 'Восстановить' } : {})
    })

    // Check 5: Windows system proxy (stuck proxy breaks TUN routing)
    const proxyEnabled = Boolean(psData.ProxyEnable)
    checks.push({
      id: 'system-proxy',
      title: 'Системный прокси Windows',
      status: proxyEnabled ? 'warn' : 'ok',
      detail: proxyEnabled
        ? `Включён сторонний системный прокси (${psData.ProxyServer || 'указан в Windows'}) — он может перехватывать трафик мимо VPN.`
        : 'Системный прокси отключён, трафик идёт напрямую.',
      ...(proxyEnabled ? { fixId: 'reset-proxy' as DeviceFixId, fixLabel: 'Сбросить' } : {})
    })

    // Check 6: System clock synchronization (critical for VLESS Reality TLS)
    const w32Running = !psData.W32TimeState || psData.W32TimeState === 'Running'
    checks.push({
      id: 'system-clock',
      title: 'Точность системных часов',
      status: w32Running ? 'ok' : 'warn',
      detail: w32Running
        ? 'Служба синхронизации времени работает — защищённое соединение будет стабильным.'
        : 'Служба времени Windows остановлена. Рассинхрон часов более чем на 1 минуту может мешать подключению.',
      ...(!w32Running ? { fixId: 'sync-time' as DeviceFixId, fixLabel: 'Синхронизировать' } : {})
    })

    // Check 7: Timezone readiness (detect stuck fake timezone when VPN is OFF)
    const currentTz = psData.TimezoneId || ''
    const isStuckFakeTz =
      !vpnRunning &&
      Boolean(currentTz) &&
      Boolean(settings.realZone) &&
      currentTz === settings.fakeZone &&
      settings.realZone !== settings.fakeZone
    checks.push({
      id: 'timezone',
      title: 'Часовой пояс системы',
      status: isStuckFakeTz ? 'warn' : 'ok',
      detail: isStuckFakeTz
        ? `Остался подменный часовой пояс (${formatTimezoneShort(currentTz)}) при выключенном VPN.`
        : currentTz
        ? `Текущий пояс: ${formatTimezoneShort(currentTz)}.`
        : `Домашний пояс: ${formatTimezoneShort(settings.realZone)}.`,
      ...(isStuckFakeTz ? { fixId: 'restore-network' as DeviceFixId, fixLabel: 'Вернуть' } : {})
    })

    // Check 8: Windows Geolocation service (handles Windows LTSC where lfsvc is absent gracefully)
    const lfsvcState = psData.LfsvcState || 'Stopped'
    const isLtscMissing = lfsvcState === 'Missing'
    checks.push({
      id: 'geolocation',
      title: 'Служба геолокации Windows',
      status: 'ok',
      detail: isLtscMissing
        ? 'Служба геолокации отсутствует в этой сборке Windows — утечка координат исключена.'
        : lfsvcState === 'Running'
        ? 'Служба активна и будет автоматически отключена на время работы VPN.'
        : 'Служба геолокации выключена.'
    })

    // Check 9: Conflicting VPN apps or orphaned sing-box process
    const rawConflicting = Array.isArray(psData.ConflictingProcesses)
      ? psData.ConflictingProcesses
      : (psData.ConflictingProcesses ? [psData.ConflictingProcesses] : [])
    const conflictingList = rawConflicting
      .map(String)
      .filter((p) => CONFLICTING_VPN_PROCESSES.includes(p.toLowerCase()))
    const hasOrphanSingbox = Boolean(psData.OrphanSingbox) && !vpnRunning
    checks.push({
      id: 'conflicts',
      title: 'Конфликтующие процессы',
      status: hasOrphanSingbox ? 'fail' : conflictingList.length > 0 ? 'warn' : 'ok',
      detail: hasOrphanSingbox
        ? 'Обнаружен зависший фоновый процесс ядра VPN от предыдущего запуска.'
        : conflictingList.length > 0
        ? `Запущены другие VPN-клиенты (${conflictingList.join(', ')}) — они могут конфликтовать с туннелем.`
        : 'Сторонних VPN-процессов и зависших копий не обнаружено.',
      ...(hasOrphanSingbox ? { fixId: 'kill-orphan-singbox' as DeviceFixId, fixLabel: 'Завершить' } : {})
    })

    // Check 10: Windows Firewall rule for sing-box
    const hasFwRule = psData.FirewallRuleExists !== false
    checks.push({
      id: 'firewall',
      title: 'Брандмауэр Windows',
      status: hasFwRule ? 'ok' : 'warn',
      detail: hasFwRule
        ? 'Разрешающее правило брандмауэра для ядра VPN настроено.'
        : 'Отсутствует исключение брандмауэра Windows — система может блокировать туннель.',
      ...(!hasFwRule ? { fixId: 'firewall-rule' as DeviceFixId, fixLabel: 'Добавить правило' } : {})
    })

    // Check 11: Active profile server reachability
    checks.push({
      id: 'server-reachability',
      title: 'Доступность сервера VPN',
      status: result.vpsReachable ? 'ok' : 'fail',
      detail: result.vpsReachable
        ? `Сервер отвечает стабильно (${result.vpsLatencyMs} мс).`
        : 'Сервер профиля не отвечает. Проверьте интернет-соединение или выберите другой профиль.'
    })

    // Check 12: Home / Office environment check
    checks.push({
      id: 'network-mode',
      title: 'Режим сети («Дом / Офис»)',
      status: 'ok',
      detail: result.recommendedMode === 'office'
        ? `Корпоративное окружение (${result.domainName}) — рекомендуется режим «Офис».`
        : 'Домашнее окружение — рекомендуется режим «Дом».'
    })

    result.checks = checks
    result.totalCount = checks.length
    result.readyCount = checks.filter((c) => c.status === 'ok').length
    result.fixableCount = checks.filter((c) => Boolean(c.fixId)).length

    return result
  }

  /**
   * Safely executes one or all fixable repairs strictly under StateMachine.withLock().
   */
  public async runAutoFix(target: DeviceFixId | 'all'): Promise<AutoFixResult> {
    const stateMachine = StateMachine.getInstance()
    const logService = LogService.getInstance()

    return stateMachine.withLock(async () => {
      const preAudit = await this.performAudit()
      const fixIds: DeviceFixId[] =
        target === 'all'
          ? Array.from(new Set(preAudit.checks.map((c) => c.fixId).filter((id): id is DeviceFixId => Boolean(id))))
          : [target]

      const results: AutoFixItemResult[] = []

      for (const fixId of fixIds) {
        const res = await this.executeSingleFix(fixId)
        results.push(res)
        logService.addLog(
          `Диагностика устройства: ${res.message}`,
          res.success ? 'success' : 'warn',
          'security'
        )
      }

      const postAudit = await this.performAudit()
      const allSucceeded = results.every((r) => r.success)
      return {
        success: allSucceeded,
        results,
        audit: postAudit
      }
    })
  }

  private async executeSingleFix(fixId: DeviceFixId): Promise<AutoFixItemResult> {
    try {
      switch (fixId) {
        case 'reset-proxy': {
          await execFileAsync('reg.exe', [
            'add',
            'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
            '/v', 'ProxyEnable',
            '/t', 'REG_DWORD',
            '/d', '0',
            '/f'
          ], { timeout: 5000 })
          return { fixId, success: true, message: 'Системный прокси Windows отключён.' }
        }

        case 'sync-time': {
          let anyOk = false
          try {
            await execFileAsync('sc.exe', ['config', 'W32Time', 'start=', 'auto'], { timeout: 5000 })
            anyOk = true
          } catch {}
          try {
            await execFileAsync('net.exe', ['start', 'W32Time'], { timeout: 5000 })
            anyOk = true
          } catch {}
          try {
            await execFileAsync('w32tm.exe', ['/resync', '/force'], { timeout: 8000 })
            anyOk = true
          } catch {}
          if (!anyOk) {
            return { fixId, success: false, message: 'Не удалось синхронизировать системные часы — проверьте права администратора.' }
          }
          return { fixId, success: true, message: 'Системные часы синхронизированы с сервером времени.' }
        }

        case 'restore-network': {
          const settings = SettingsService.getInstance().loadSettings()
          const residentService = ResidentShieldService.getInstance()
          await residentService.restoreRegularNetwork()
          if (settings.realZone) {
            await residentService.setSystemTimezone(settings.realZone)
          }
          await residentService.startLfsvc()
          return { fixId, success: true, message: 'Сетевые адаптеры, DNS, часовой пояс и геолокация восстановлены.' }
        }

        case 'kill-orphan-singbox': {
          let killedOk = false
          try {
            await execFileAsync('taskkill.exe', ['/F', '/IM', 'sing-box.exe', '/T'], { timeout: 5000 })
            killedOk = true
          } catch {}
          await NetworkService.getInstance().flushDns()
          if (!killedOk && await SingBoxService.getInstance().isRunning(true)) {
            return { fixId, success: false, message: 'Не удалось завершить зависший процесс ядра VPN — проверьте права администратора.' }
          }
          return { fixId, success: true, message: 'Зависший процесс ядра VPN завершён.' }
        }

        case 'firewall-rule': {
          const binary = SingBoxService.getInstance().getBinaryPath()
          if (!binary) {
            return { fixId, success: false, message: 'Не найден исполняемый файл ядра VPN для добавления в брандмауэр.' }
          }
          const exeB64 = Buffer.from(binary.exePath, 'utf8').toString('base64')
          await runPowerShell(
            `
            $exe = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${exeB64}'));
            Remove-NetFirewallRule -DisplayName 'Exilium Switch VPN Core' -ErrorAction SilentlyContinue;
            New-NetFirewallRule -DisplayName 'Exilium Switch VPN Core' -Direction Inbound -Program $exe -Action Allow -Profile Any -ErrorAction Stop | Out-Null;
            New-NetFirewallRule -DisplayName 'Exilium Switch VPN Core' -Direction Outbound -Program $exe -Action Allow -Profile Any -ErrorAction Stop | Out-Null;
            `,
            10000
          )
          return { fixId, success: true, message: 'Разрешающее правило брандмауэра Windows обновлено.' }
        }

        case 'migrate-config': {
          const count = ProfileService.getInstance().migrateAllProfiles()
          return {
            fixId,
            success: true,
            message: count > 0
              ? `Обновлена конфигурация профилей (${count} шт.).`
              : 'Конфигурация профилей проверена и актуальна.'
          }
        }

        default: {
          return { fixId, success: false, message: 'Неизвестное действие исправления.' }
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      return { fixId, success: false, message: `Не удалось выполнить исправление: ${msg}` }
    }
  }
}
