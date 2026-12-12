import { describe, it, expect, beforeEach, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import net from 'node:net'
import * as execModule from '../../electron/utils/exec'
import { AuditService } from '../../electron/services/audit.service'
import { SingBoxService } from '../../electron/services/singbox.service'
import { ResidentShieldService } from '../../electron/services/resident-shield.service'
import { NetworkService } from '../../electron/services/network.service'
import { ProfileService } from '../../electron/services/profile.service'
import { SettingsService } from '../../electron/services/settings.service'

describe('AuditService — 12 Device Readiness Checks & Auto-Fix', () => {
  let auditService: AuditService

  beforeEach(() => {
    vi.restoreAllMocks()
    auditService = AuditService.getInstance()
  })

  function mockSocket(ok = true) {
    vi.spyOn(net, 'createConnection').mockImplementation(((_opts: unknown, cb?: () => void) => {
      const sock = new EventEmitter() as unknown as net.Socket
      ;(sock as any).end = vi.fn()
      ;(sock as any).destroy = vi.fn()
      queueMicrotask(() => {
        if (ok) cb?.()
        else sock.emit('error', new Error('ECONNREFUSED'))
      })
      return sock
    }) as typeof net.createConnection)
  }

  it('detects stuck loopback DNS, enabled proxy, stopped W32Time, LTSC missing lfsvc, orphan sing-box, and excludes home DHCP suffixes', async () => {
    mockSocket(true)
    vi.spyOn(SingBoxService.getInstance(), 'isRunning').mockResolvedValue(false)
    vi.spyOn(SingBoxService.getInstance(), 'getBinaryPath').mockReturnValue({
      exePath: 'C:\\app\\sing-box\\sing-box.exe',
      dir: 'C:\\app\\sing-box'
    })
    vi.spyOn(SettingsService.getInstance(), 'loadSettings').mockReturnValue({
      realZone: 'Tomsk Standard Time',
      fakeZone: 'W. Europe Standard Time',
      autoStart: false,
      minimizeToTray: true,
      startMinimized: false,
      notificationsEnabled: true,
      appMode: 'home'
    })
    vi.spyOn(execModule, 'runPowerShell').mockResolvedValueOnce(
      JSON.stringify({
        Hostname: 'FRIEND-LAPTOP',
        CurrentUser: 'FRIEND-LAPTOP\\Alex',
        IsAdmin: true,
        DomainJoined: false,
        DomainName: 'WORKGROUP',
        DomainControllers: [],
        DefaultGateway: '192.168.0.1',
        IpAddress: '192.168.0.15',
        DnsServers: ['127.0.0.1'],
        DnsSuffixes: ['home.arpa', 'lan'],
        ProxyEnable: 1,
        ProxyServer: '127.0.0.1:10808',
        TimezoneId: 'W. Europe Standard Time',
        LfsvcState: 'Missing',
        W32TimeState: 'Stopped',
        FirewallRuleExists: false,
        ConflictingProcesses: [],
        OrphanSingbox: true
      })
    )

    const result = await auditService.performAudit()

    // Home DHCP suffixes (home.arpa, lan) must NOT trigger Office mode
    expect(result.recommendedMode).toBe('home')
    expect(result.checks).toHaveLength(12)
    expect(result.totalCount).toBe(12)
    expect(result.fixableCount).toBeGreaterThanOrEqual(5)

    const byId = Object.fromEntries(result.checks.map((c) => [c.id, c]))
    expect(byId['network-dns'].status).toBe('fail')
    expect(byId['network-dns'].fixId).toBe('restore-network')
    expect(byId['system-proxy'].status).toBe('warn')
    expect(byId['system-proxy'].fixId).toBe('reset-proxy')
    expect(byId['system-clock'].status).toBe('warn')
    expect(byId['system-clock'].fixId).toBe('sync-time')
    expect(byId['timezone'].status).toBe('warn')
    expect(byId['geolocation'].status).toBe('ok') // LTSC missing lfsvc is safe!
    expect(byId['conflicts'].status).toBe('fail')
    expect(byId['conflicts'].fixId).toBe('kill-orphan-singbox')
    expect(byId['firewall'].status).toBe('warn')
    expect(byId['firewall'].fixId).toBe('firewall-rule')
  })

  it('executes individual and bulk auto-fixes safely under StateMachine lock', async () => {
    mockSocket(true)
    const execSpy = vi.spyOn(execModule, 'execFileAsync').mockResolvedValue({ stdout: '', stderr: '' })
    const psSpy = vi.spyOn(execModule, 'runPowerShell').mockResolvedValue(
      JSON.stringify({
        Hostname: 'TEST-PC',
        CurrentUser: 'TEST\\User',
        IsAdmin: true,
        DomainJoined: false,
        DomainName: 'WORKGROUP',
        DomainControllers: [],
        DefaultGateway: '192.168.1.1',
        IpAddress: '192.168.1.2',
        DnsServers: ['192.168.1.1'],
        DnsSuffixes: [],
        ProxyEnable: 1,
        W32TimeState: 'Stopped',
        FirewallRuleExists: false,
        OrphanSingbox: true
      })
    )
    vi.spyOn(SingBoxService.getInstance(), 'isRunning').mockResolvedValue(false)
    vi.spyOn(SingBoxService.getInstance(), 'getBinaryPath').mockReturnValue({
      exePath: 'C:\\app\\sing-box\\sing-box.exe',
      dir: 'C:\\app\\sing-box'
    })
    const restoreSpy = vi.spyOn(ResidentShieldService.getInstance(), 'restoreRegularNetwork').mockResolvedValue()
    vi.spyOn(ResidentShieldService.getInstance(), 'setSystemTimezone').mockResolvedValue(true)
    vi.spyOn(ResidentShieldService.getInstance(), 'startLfsvc').mockResolvedValue(true)
    vi.spyOn(NetworkService.getInstance(), 'flushDns').mockResolvedValue()
    const migrateSpy = vi.spyOn(ProfileService.getInstance(), 'migrateAllProfiles').mockReturnValue(1)

    const proxyFix = await auditService.runAutoFix('reset-proxy')
    expect(proxyFix.success).toBe(true)
    expect(execSpy).toHaveBeenCalledWith('reg.exe', expect.arrayContaining(['ProxyEnable', '/d', '0']), expect.any(Object))

    const timeFix = await auditService.runAutoFix('sync-time')
    expect(timeFix.success).toBe(true)
    expect(execSpy).toHaveBeenCalledWith('w32tm.exe', ['/resync', '/force'], expect.any(Object))

    const netFix = await auditService.runAutoFix('restore-network')
    expect(netFix.success).toBe(true)
    expect(restoreSpy).toHaveBeenCalled()

    const orphanFix = await auditService.runAutoFix('kill-orphan-singbox')
    expect(orphanFix.success).toBe(true)

    const fwFix = await auditService.runAutoFix('firewall-rule')
    expect(fwFix.success).toBe(true)
    expect(psSpy).toHaveBeenCalled()

    const migFix = await auditService.runAutoFix('migrate-config')
    expect(migFix.success).toBe(true)
    expect(migrateSpy).toHaveBeenCalled()

    const allFix = await auditService.runAutoFix('all')
    expect(allFix.success).toBe(true)
    expect(allFix.results.length).toBeGreaterThanOrEqual(3)
  })

  it('handles scalar ConflictingProcesses string, reports failed sync-time/kill-orphan accurately, and rejects unknown fixId safely', async () => {
    mockSocket(true)
    vi.spyOn(SingBoxService.getInstance(), 'isRunning').mockResolvedValue(false)
    vi.spyOn(SingBoxService.getInstance(), 'getBinaryPath').mockReturnValue({
      exePath: 'C:\\app\\sing-box\\sing-box.exe',
      dir: 'C:\\app\\sing-box'
    })
    vi.spyOn(execModule, 'runPowerShell').mockResolvedValue(
      JSON.stringify({
        Hostname: 'TEST-PC',
        CurrentUser: 'TEST\\User',
        IsAdmin: true,
        DomainJoined: false,
        DomainName: 'WORKGROUP',
        DefaultGateway: '192.168.1.1',
        IpAddress: '192.168.1.2',
        DnsServers: ['1.1.1.1'],
        DnsSuffixes: [],
        ProxyEnable: 0,
        W32TimeState: 'Running',
        FirewallRuleExists: true,
        ConflictingProcesses: 'AmneziaVPN',
        OrphanSingbox: false
      })
    )

    const audit = await auditService.performAudit()
    const conflictsCheck = audit.checks.find((c) => c.id === 'conflicts')
    expect(conflictsCheck?.status).toBe('warn')
    expect(conflictsCheck?.detail).toContain('AmneziaVPN')

    // When all time-sync commands fail, sync-time must report success: false
    vi.spyOn(execModule, 'execFileAsync').mockRejectedValue(new Error('Access denied'))
    const failedTime = await auditService.runAutoFix('sync-time')
    expect(failedTime.success).toBe(false)
    expect(failedTime.results[0].success).toBe(false)

    // Unknown fixId must never throw TypeError
    const unknownRes = await auditService.runAutoFix('bogus-fix' as any)
    expect(unknownRes.success).toBe(false)
    expect(unknownRes.results[0].message).toContain('Неизвестное')
  })
})
