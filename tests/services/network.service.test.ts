import { describe, it, expect, beforeEach, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import net from 'node:net'
import { NetworkService } from '../../electron/services/network.service'
import * as execModule from '../../electron/utils/exec'

describe('NetworkService Engine (Isolated)', () => {
  let networkService: NetworkService

  beforeEach(() => {
    networkService = NetworkService.getInstance()
    networkService.clearAdapterCache()
    networkService.notifyTunnelStopped()
    vi.restoreAllMocks()
  })

  it('should discover physical adapters via UTF-8 PowerShell JSON including Cyrillic names', async () => {
    vi.spyOn(execModule, 'runPowerShell').mockResolvedValueOnce(
      JSON.stringify(['Ethernet', 'Беспроводная сеть', 'Tailscale', 'singbox-tun0'])
    )

    const adapters = await networkService.getPhysicalAdapters(true)
    expect(adapters).toEqual(['Ethernet', 'Беспроводная сеть'])
  })

  it('should fallback to netsh when PowerShell adapter discovery fails', async () => {
    vi.spyOn(execModule, 'runPowerShell').mockRejectedValueOnce(new Error('CIM unavailable'))
    const netshOutput = `
Admin State    State          Type             Interface Name
-------------------------------------------------------------------------
Enabled        Disconnected   Dedicated        Подключение по локальной сети
Enabled        Connected      Dedicated        Ethernet
Enabled        Connected      Dedicated        Tailscale
Enabled        Connected      Dedicated        singbox-tun0
Enabled        Connected      Dedicated        wintun
`
    vi.spyOn(execModule, 'execFileAsync').mockResolvedValueOnce({
      stdout: netshOutput,
      stderr: ''
    })

    const adapters = await networkService.getPhysicalAdapters(true)
    expect(adapters).toEqual(['Ethernet'])
  })

  it('should fallback to default adapter names when both PowerShell and netsh fail', async () => {
    vi.spyOn(execModule, 'runPowerShell').mockRejectedValueOnce(new Error('PS failed'))
    vi.spyOn(execModule, 'execFileAsync').mockRejectedValueOnce(new Error('netsh failed'))

    const adapters = await networkService.getPhysicalAdapters(true)
    expect(adapters).toEqual(['Ethernet', 'Ethernet 2', 'Wi-Fi'])
  })

  it('should query adapter DNS configurations (DHCP vs Static)', async () => {
    vi.spyOn(execModule, 'runPowerShell').mockResolvedValueOnce(
      JSON.stringify([
        { interfaceAlias: 'Ethernet', isDhcp: false, serverAddresses: ['192.168.12.223', '192.168.12.222'] },
        { interfaceAlias: 'Wi-Fi', isDhcp: true, serverAddresses: ['192.168.1.1'] }
      ])
    )

    const configs = await networkService.getAdapterDnsConfigs(['Ethernet', 'Wi-Fi'])
    expect(configs).toEqual([
      { interfaceAlias: 'Ethernet', isDhcp: false, serverAddresses: ['192.168.12.223', '192.168.12.222'] },
      { interfaceAlias: 'Wi-Fi', isDhcp: true, serverAddresses: ['192.168.1.1'] }
    ])
  })

  it('should parse latency from ICMP ping output in english format', async () => {
    vi.spyOn(execModule, 'execFileAsync').mockResolvedValueOnce({
      stdout: 'Reply from 89.124.94.246: bytes=32 time=95ms TTL=54',
      stderr: ''
    })

    const res = await networkService.testLatency('89.124.94.246')
    expect(res.latencyMs).toBe(95)
  })

  it('should parse latency from ICMP ping output in russian format', async () => {
    vi.spyOn(execModule, 'execFileAsync').mockResolvedValueOnce({
      stdout: 'Ответ от 89.124.94.246: число байт=32 время=110мс TTL=54',
      stderr: ''
    })

    const res = await networkService.testLatency('89.124.94.246')
    expect(res.latencyMs).toBe(110)
  })

  it('should parse latency from Russian Windows OEM CP866 mojibake ping output via TTL anchor', async () => {
    vi.spyOn(execModule, 'execFileAsync').mockResolvedValueOnce({
      stdout: [
        '⢥  89.124.94.246: ᫮ =32 ६=94 TTL=58',
        '⢥  89.124.94.246: ᫮ =32 ६=96 TTL=58',
        '    쭮 = 94ᥪ, ᨬ쭮 = 96 ᥪ, । = 95 ᥪ'
      ].join('\r\n'),
      stderr: ''
    })

    const res = await networkService.testLatency('89.124.94.246')
    expect(res.latencyMs).toBe(95)
  })

  it('should fallback to TCP handshake measurement when ICMP ping fails', async () => {
    vi.spyOn(execModule, 'execFileAsync').mockRejectedValueOnce(new Error('ICMP blocked'))
    vi.spyOn(net, 'createConnection').mockImplementation(((_opts: unknown, cb?: () => void) => {
      const sock = new EventEmitter() as unknown as net.Socket
      ;(sock as any).destroy = vi.fn()
      setTimeout(() => cb?.(), 10)
      return sock
    }) as typeof net.createConnection)

    const res = await networkService.testLatency('89.124.94.246', 443)
    expect(res.latencyMs).toBeGreaterThanOrEqual(3)
  })

  it('should return null latency and error message when both ICMP and TCP fail', async () => {
    vi.spyOn(execModule, 'execFileAsync').mockRejectedValueOnce(new Error('ICMP blocked'))
    vi.spyOn(net, 'createConnection').mockImplementation((() => {
      const sock = new EventEmitter() as unknown as net.Socket
      ;(sock as any).destroy = vi.fn()
      queueMicrotask(() => sock.emit('error', new Error('ECONNREFUSED')))
      return sock
    }) as typeof net.createConnection)

    const res = await networkService.testLatency('192.0.2.1', 443)
    expect(res.latencyMs).toBeNull()
    expect(res.error).toContain('ECONNREFUSED')
  })

  it('should ignore fake <=2ms Wintun ICMP replies for remote hosts and fallback to TCP', async () => {
    vi.spyOn(execModule, 'execFileAsync').mockResolvedValueOnce({
      stdout: 'Reply from 89.124.94.246: bytes=32 time<1ms TTL=64\nAverage = 0ms',
      stderr: ''
    })
    vi.spyOn(net, 'createConnection').mockImplementation((() => {
      const sock = new EventEmitter() as unknown as net.Socket
      ;(sock as any).destroy = vi.fn()
      queueMicrotask(() => sock.emit('timeout'))
      return sock
    }) as typeof net.createConnection)

    const res = await networkService.testLatency('192.0.2.1', 65534)
    expect(res.latencyMs).toBeNull()
    expect(res.error).toContain('Таймаут')
  })

  it('should execute flushDns safely in test mode', async () => {
    await expect(networkService.flushDns()).resolves.not.toThrow()
  })

  it('should record and reset tunnel start time and apply convergence delay', async () => {
    vi.spyOn(execModule, 'execFileAsync').mockResolvedValue({
      stdout: 'Reply from 89.124.94.246: bytes=32 time=45ms TTL=54',
      stderr: ''
    })

    const before = Date.now()
    networkService.notifyTunnelStarted()
    expect(networkService.getLastTunnelStartTime()).toBeGreaterThanOrEqual(before)

    networkService.notifyTunnelStarted(Date.now() - 500)
    const t0 = Date.now()
    const res = await networkService.testLatency('89.124.94.246')
    expect(res.latencyMs).toBe(45)
    expect(Date.now() - t0).toBeGreaterThanOrEqual(20)
    expect(networkService.getLastTunnelStartTime()).toBe(0)

    networkService.notifyTunnelStarted()
    networkService.notifyTunnelStopped()
    expect(networkService.getLastTunnelStartTime()).toBe(0)
  })

  it('should resolve active server host and port safely with fallback', () => {
    const target = networkService.resolveActiveServerTarget()
    expect(target.host.length).toBeGreaterThan(0)
    expect(target.port).toBeGreaterThan(0)
  })
})
