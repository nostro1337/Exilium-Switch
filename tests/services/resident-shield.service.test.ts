import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

vi.mock('../../electron/utils/exec', () => ({
  execFileAsync: vi.fn(async (file: string, args: string[] = []) => {
    if (file.includes('tzutil')) {
      if (args.includes('/g')) return { stdout: 'Tomsk Standard Time\r\n', stderr: '' }
      return { stdout: '', stderr: '' }
    }
    if (file.includes('sc.exe')) {
      return { stdout: 'STATE: 4 RUNNING\r\n', stderr: '' }
    }
    return { stdout: 'Running\r\n', stderr: '' }
  }),
  execFileSyncSafe: vi.fn((file: string) => {
    if (file.includes('tzutil')) return 'Tomsk Standard Time'
    return ''
  }),
  runPowerShell: vi.fn(async () => '[]'),
  encodePowerShellCommand: vi.fn((s: string) => Buffer.from(s, 'utf16le').toString('base64')),
  setRegistryDword: vi.fn(async () => true),
  isValidWindowsTimezoneId: vi.fn((z: string) => /^[A-Za-z0-9 .+\-_]{2,64}$/.test((z || '').trim()))
}))

import { ResidentShieldService } from '../../electron/services/resident-shield.service'
import { NetworkService } from '../../electron/services/network.service'
import { clearResidentState, loadResidentState, updateResidentState } from '../../electron/services/resident-state'
import * as execModule from '../../electron/utils/exec'

describe('ResidentShieldService Security, DNS Backup & Full Rollback', () => {
  let residentService: ResidentShieldService

  beforeEach(() => {
    vi.clearAllMocks()
    clearResidentState()
    residentService = ResidentShieldService.getInstance()
    ;(residentService as any).residentActive = false
    ;(residentService as any).savedDnsByAdapter = []
  })

  afterEach(() => {
    clearResidentState()
  })

  it('should reject PowerShell injection payloads in setSystemTimezone', async () => {
    const ok = await residentService.setSystemTimezone("'; Start-Process calc.exe; '")
    expect(ok).toBe(false)
    expect(execModule.execFileAsync).not.toHaveBeenCalled()
    expect(execModule.runPowerShell).not.toHaveBeenCalled()
  })

  it('should query system timezone and lfsvc status cleanly', async () => {
    expect(await residentService.getSystemTimezone()).toBe('Tomsk Standard Time')
    expect(await residentService.getLfsvcStatus()).toBe('Running')
  })

  it('should save original static DNS before lockdown and restore it on disableResidentMode', async () => {
    vi.spyOn(NetworkService.getInstance(), 'getPhysicalAdapters').mockResolvedValue(['Ethernet'])
    vi.spyOn(NetworkService.getInstance(), 'getAdapterDnsConfigs').mockResolvedValue([
      { interfaceAlias: 'Ethernet', isDhcp: false, serverAddresses: ['10.10.0.10', '10.10.0.11'] }
    ])

    await residentService.enableResidentMode('W. Europe Standard Time', 'Tomsk Standard Time')

    const persisted = loadResidentState()
    expect(persisted?.residentActive).toBe(true)
    expect(persisted?.savedRealZone).toBe('Tomsk Standard Time')
    expect(persisted?.savedDnsByAdapter).toEqual([
      { interfaceAlias: 'Ethernet', isDhcp: false, serverAddresses: ['10.10.0.10', '10.10.0.11'] }
    ])

    // Registry anti-leak flags enabled
    expect(execModule.setRegistryDword).toHaveBeenCalledWith(
      'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient',
      'DisableSmartNameResolution',
      1
    )

    vi.mocked(execModule.runPowerShell).mockClear()
    vi.mocked(execModule.setRegistryDword).mockClear()

    await residentService.disableResidentMode('Tomsk Standard Time')

    // Registry anti-leak flags reset to 0
    expect(execModule.setRegistryDword).toHaveBeenCalledWith(
      'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient',
      'DisableSmartNameResolution',
      0
    )
    expect(execModule.setRegistryDword).toHaveBeenCalledWith(
      'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Dnscache\\Parameters',
      'DisableParallelAandAAAA',
      0
    )
    // State file cleared after clean disable
    expect(loadResidentState()).toBeNull()
  })

  it('should skip syncEmergencyCleanup when no Resident Shield session was active', () => {
    residentService.syncEmergencyCleanup('Tomsk Standard Time')
    expect(execModule.execFileSyncSafe).not.toHaveBeenCalled()
  })

  it('should execute full synchronous rollback (PID, TZ, lfsvc, HKCU+HKLM, DNS/IPv6, registry) when session was active', () => {
    updateResidentState({
      residentActive: true,
      savedRealZone: 'Tomsk Standard Time',
      singboxPid: 7777,
      savedDnsByAdapter: [{ interfaceAlias: 'Ethernet', isDhcp: false, serverAddresses: ['10.0.0.1'] }]
    })

    residentService.syncEmergencyCleanup('Tomsk Standard Time')

    const calls = vi.mocked(execModule.execFileSyncSafe).mock.calls
    expect(calls.some(([bin, args]) => bin === 'taskkill.exe' && args.includes('IMAGENAME eq sing-box.exe') && args.includes('PID eq 7777'))).toBe(true)
    expect(calls.some(([bin, args]) => bin === 'tzutil.exe' && args.includes('Tomsk Standard Time'))).toBe(true)
    expect(calls.some(([bin, args]) => bin === 'reg.exe' && args.some(a => a.includes('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager')))).toBe(true)
    expect(calls.some(([bin, args]) => bin === 'reg.exe' && args.some(a => a.includes('HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager')))).toBe(true)
    expect(calls.some(([bin, args]) => bin === 'reg.exe' && args.includes('DisableSmartNameResolution') && args.includes('0'))).toBe(true)
    expect(calls.some(([bin, args]) => bin === 'reg.exe' && args.includes('DisableParallelAandAAAA') && args.includes('0'))).toBe(true)
    expect(calls.some(([bin, args]) => bin === 'powershell.exe' && args.includes('-EncodedCommand'))).toBe(true)
    expect(loadResidentState()).toBeNull()
  })

  it('should dynamically discover physical adapters in syncEmergencyCleanup when savedDnsByAdapter is empty', () => {
    updateResidentState({
      residentActive: true,
      savedRealZone: 'Russian Standard Time'
    })

    residentService.syncEmergencyCleanup('Tomsk Standard Time')

    const calls = vi.mocked(execModule.execFileSyncSafe).mock.calls
    // Saved real zone takes precedence over fallback settings zone
    expect(calls.some(([bin, args]) => bin === 'tzutil.exe' && args.includes('Russian Standard Time'))).toBe(true)

    const psCall = calls.find(([bin, args]) => bin === 'powershell.exe' && args.includes('-EncodedCommand'))
    expect(psCall).toBeDefined()
    const encodedIdx = psCall![1].indexOf('-EncodedCommand')
    const decodedScript = Buffer.from(psCall![1][encodedIdx + 1], 'base64').toString('utf16le')
    expect(decodedScript).toContain('Get-NetAdapter -Physical')
    expect(decodedScript).toContain('ResetServerAddresses')
  })

  it('should use fast native netsh for ASCII adapters and PowerShell fallback for Cyrillic adapters during lockdown/restore', async () => {
    vi.spyOn(NetworkService.getInstance(), 'getPhysicalAdapters').mockResolvedValue(['Ethernet', 'Беспроводная сеть'])
    vi.spyOn(NetworkService.getInstance(), 'getAdapterDnsConfigs').mockResolvedValue([
      { interfaceAlias: 'Ethernet', isDhcp: true, serverAddresses: ['192.168.0.1'] },
      { interfaceAlias: 'Беспроводная сеть', isDhcp: false, serverAddresses: ['10.10.0.10'] }
    ])

    await residentService.applyAntiLeakLockdown()

    const execCalls = vi.mocked(execModule.execFileAsync).mock.calls
    expect(execCalls.some(([bin, args]) => bin === 'netsh.exe' && args.includes('name=Ethernet') && args.includes('address=8.8.8.8'))).toBe(true)
    expect(execCalls.some(([bin, args]) => bin === 'netsh.exe' && args.includes('name=Ethernet') && args.includes('address=1.1.1.1'))).toBe(true)
    // Cyrillic adapter falls back to UTF-8 PowerShell
    expect(execModule.runPowerShell).toHaveBeenCalled()

    vi.mocked(execModule.execFileAsync).mockClear()
    vi.mocked(execModule.runPowerShell).mockClear()

    await residentService.restoreRegularNetwork()

    const restoreCalls = vi.mocked(execModule.execFileAsync).mock.calls
    expect(restoreCalls.some(([bin, args]) => bin === 'netsh.exe' && args.includes('name=Ethernet') && args.includes('source=dhcp'))).toBe(true)
    expect(execModule.runPowerShell).toHaveBeenCalled()
  })
})
