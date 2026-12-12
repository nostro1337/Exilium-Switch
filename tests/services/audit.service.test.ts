import { describe, it, expect, beforeEach, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import net from 'node:net'
import * as execModule from '../../electron/utils/exec'
import { AuditService } from '../../electron/services/audit.service'

describe('AuditService System & Domain Analyzer (Isolated)', () => {
  let auditService: AuditService

  beforeEach(() => {
    vi.restoreAllMocks()
    auditService = AuditService.getInstance()
  })

  function mockSocketConnect(shouldSucceed: boolean) {
    return vi.spyOn(net, 'createConnection').mockImplementation(((_opts: unknown, cb?: () => void) => {
      const sock = new EventEmitter() as unknown as net.Socket
      ;(sock as any).end = vi.fn()
      ;(sock as any).destroy = vi.fn()
      queueMicrotask(() => {
        if (shouldSucceed) {
          cb?.()
        } else {
          sock.emit('error', new Error('ECONNREFUSED'))
        }
      })
      return sock
    }) as typeof net.createConnection)
  }

  it('should recommend home mode on standalone workgroup PC', async () => {
    mockSocketConnect(true)
    vi.spyOn(execModule, 'runPowerShell').mockResolvedValueOnce(
      JSON.stringify({
        Hostname: 'HOME-PC',
        CurrentUser: 'HOME-PC\\Nostro',
        IsAdmin: true,
        DomainJoined: false,
        DomainName: 'WORKGROUP',
        DomainControllers: [],
        DefaultGateway: '192.168.1.1',
        IpAddress: '192.168.1.50',
        DnsServers: ['192.168.1.1'],
        DnsSuffixes: []
      })
    )

    const result = await auditService.performAudit()
    expect(result.hostname).toBe('HOME-PC')
    expect(result.isAdministrator).toBe(true)
    expect(result.domainJoined).toBe(false)
    expect(result.vpsReachable).toBe(true)
    expect(result.vpsLatencyMs).toBeGreaterThanOrEqual(0)
    expect(result.recommendedMode).toBe('home')
  })

  it('should recommend office mode when Active Directory domain and DCs are detected', async () => {
    mockSocketConnect(true)
    vi.spyOn(execModule, 'runPowerShell').mockResolvedValueOnce(
      JSON.stringify({
        Hostname: 'WORK-PC',
        CurrentUser: 'AVIABASA\\user',
        IsAdmin: true,
        DomainJoined: true,
        DomainName: 'aviabasa.local',
        DomainControllers: [{ Name: 'dc01.aviabasa.local', IP: '192.168.12.223' }],
        DefaultGateway: '192.168.12.1',
        IpAddress: '192.168.12.42',
        DnsServers: ['192.168.12.223', '192.168.12.222'],
        DnsSuffixes: ['aviabasa.local']
      })
    )

    const result = await auditService.performAudit()
    expect(result.domainJoined).toBe(true)
    expect(result.domainName).toBe('aviabasa.local')
    expect(result.domainControllers).toEqual([{ name: 'dc01.aviabasa.local', ip: '192.168.12.223' }])
    expect(result.recommendedMode).toBe('office')
    expect(result.recommendationReason).toContain('aviabasa.local')
  })

  it('should handle VPS unreachable and PowerShell failures gracefully', async () => {
    mockSocketConnect(false)
    vi.spyOn(execModule, 'runPowerShell').mockRejectedValueOnce(new Error('PS timeout'))

    const result = await auditService.performAudit()
    expect(result.vpsReachable).toBe(false)
    expect(result.vpsLatencyMs).toBe(-1)
    expect(result.recommendedMode).toBe('home')
  })
})
