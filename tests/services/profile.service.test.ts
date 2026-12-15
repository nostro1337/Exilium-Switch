import { describe, it, expect, beforeEach, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { ProfileService } from '../../electron/services/profile.service'
import { SettingsService } from '../../electron/services/settings.service'
import { getProfilesDir } from '../../electron/utils/paths'

describe('ProfileService Security (Path Traversal), Isolation & Pure Read', () => {
  let profileService: ProfileService
  let settingsService: SettingsService

  beforeEach(() => {
    vi.restoreAllMocks()
    profileService = ProfileService.getInstance()
    settingsService = SettingsService.getInstance()
    profileService.clearAllProfiles()
    settingsService.saveSettings({ appMode: 'home', activeProfileId: undefined, activeProfileIdByMode: {} })
  })

  it('should reject Path Traversal and illegal Windows filename payloads in selectProfile, renameProfile, and deleteProfile', () => {
    const payloads = ['../settings', '..\\..\\Windows\\win', 'sub/profile', 'sub\\profile', '.', '..', 'bad\0id', '', 'CON', 'evil:ads', 'trailing.']
    for (const payload of payloads) {
      expect(profileService.resolveSafeProfilePath(payload)).toBeNull()
      expect(profileService.selectProfile(payload).success).toBe(false)
      expect(profileService.renameProfile(payload, 'ValidName').success).toBe(false)
      expect(profileService.deleteProfile(payload).success).toBe(false)
    }
  })

  it('should allow valid existing Cyrillic/space/parenthesis profile filenames while preserving directory containment', () => {
    const dir = getProfilesDir()
    const unicodeId = 'Авиабаза Офис (Основной)'
    const filePath = path.join(dir, `${unicodeId}.json`)
    fs.writeFileSync(filePath, JSON.stringify({ outbounds: [{ type: 'direct', tag: 'direct' }] }), 'utf-8')
    profileService.invalidateCache()

    expect(profileService.resolveSafeProfilePath(unicodeId)).toBe(path.resolve(filePath))
    expect(profileService.selectProfile(unicodeId).success).toBe(true)
    expect(profileService.renameProfile(unicodeId, 'Авиабаза Главный').success).toBe(true)
    expect(profileService.deleteProfile(unicodeId).success).toBe(true)
    expect(fs.existsSync(filePath)).toBe(false)
  })

  it('should reject invalid JSON content gracefully', () => {
    const res = profileService.importJsonContent('invalid { json', 'test_profile')
    expect(res.success).toBe(false)
    expect(res.error).toContain('не является валидным JSON')
  })

  it('should keep getProfiles strictly read-only without writing files or settings to disk', () => {
    const imported = profileService.importVlessLink(
      'vless://uuid-readonly@89.124.94.246:443?type=tcp&security=reality&pbk=test#ReadOnlyTest',
      'home'
    )
    expect(imported.success).toBe(true)

    profileService.invalidateCache()
    const writeSpy = vi.spyOn(fs, 'writeFileSync')
    const saveSettingsSpy = vi.spyOn(settingsService, 'saveSettings')

    const profiles = profileService.getProfiles('home', true)
    expect(profiles.length).toBeGreaterThanOrEqual(1)
    expect(writeSpy).not.toHaveBeenCalled()
    expect(saveSettingsSpy).not.toHaveBeenCalled()
  })

  it('should NOT overwrite global activeProfileId when importing into an inactive mode', () => {
    settingsService.saveSettings({ appMode: 'home' })
    const homeImport = profileService.importVlessLink(
      'vless://uuid-home@89.124.94.246:443?type=tcp&security=reality&pbk=test#MyHome',
      'home'
    )
    expect(homeImport.success).toBe(true)
    const homeId = homeImport.profile!.id
    expect(settingsService.loadSettings().activeProfileId).toBe(homeId)

    const officeImport = profileService.importVlessLink(
      'vless://uuid-office@89.124.94.246:443?type=tcp&security=reality&pbk=test#MyOffice',
      'office'
    )
    expect(officeImport.success).toBe(true)
    const officeId = officeImport.profile!.id

    // Global activeProfileId must still point to homeId while activeProfileIdByMode.office points to officeId
    const s = settingsService.loadSettings()
    expect(s.activeProfileId).toBe(homeId)
    expect(s.activeProfileIdByMode?.office).toBe(officeId)
  })

  it('should rename profiles and safely switch active profile when deleting the active one', () => {
    const p1 = profileService.importVlessLink('vless://uuid-1@89.124.94.246:443?type=tcp&security=reality&pbk=test#First', 'home')
    const p2 = profileService.importVlessLink('vless://uuid-2@89.124.94.246:443?type=tcp&security=reality&pbk=test#Second', 'home')
    expect(p1.success && p2.success).toBe(true)

    const renamed = profileService.renameProfile(p2.profile!.id, 'Renamed Server')
    expect(renamed.success).toBe(true)
    expect(renamed.profile?.name).toBe('Renamed Server')

    // Deleting active profile p2 must switch active profile to p1 (using fresh cache!)
    const delRes = profileService.deleteProfile(p2.profile!.id)
    expect(delRes.success).toBe(true)

    const activeAfterDelete = profileService.getActiveProfile('home')
    expect(activeAfterDelete?.id).toBe(p1.profile!.id)
  })

  it('should treat aviabasa and office profile names consistently in getProfiles and clearAllProfiles', () => {
    const dir = getProfilesDir()
    const aviabasaPath = path.join(dir, 'nl-reality-aviabasa-test.json')
    fs.writeFileSync(aviabasaPath, JSON.stringify({ outbounds: [{ type: 'direct', tag: 'direct' }] }), 'utf-8')
    profileService.invalidateCache()

    const officeList = profileService.getProfiles('office', true)
    expect(officeList.some(p => p.id === 'nl-reality-aviabasa-test')).toBe(true)

    const clearRes = profileService.clearAllProfiles('office')
    expect(clearRes.success).toBe(true)
    expect(fs.existsSync(aviabasaPath)).toBe(false)
  })

  it('should immediately migrate legacy profile on import', () => {
    const legacyRaw = JSON.stringify({
      dns: {
        servers: [
          { tag: 'dns-direct', type: 'udp', server: '77.88.8.8' },
          { tag: 'dns-remote', type: 'udp', server: '8.8.8.8', detour: 'proxy-out' }
        ],
        rules: [{ domain_suffix: ['ru'], server: 'dns-direct' }]
      },
      inbounds: [
        { type: 'tun', tag: 'tun-in', address: ['172.19.0.1/30', 'fd00::1/126'], stack: 'mixed' }
      ],
      outbounds: [
        {
          type: 'vless',
          tag: 'proxy-out',
          server: '89.124.94.246',
          domain_strategy: 'ipv4_only',
          tls: {
            server_name: 'vdsina.ru',
            reality: { short_id: '91c892320e' }
          }
        },
        { type: 'direct', tag: 'direct' }
      ],
      route: {
        rules: [
          { ip_is_private: true, outbound: 'direct' },
          { domain_suffix: ['ru'], outbound: 'direct' }
        ]
      }
    })

    const imported = profileService.importJsonContent(legacyRaw, 'legacy_test_profile', 'home')
    expect(imported.success).toBe(true)
    const diskContent = JSON.parse(fs.readFileSync(imported.profile!.path, 'utf-8'))
    expect(diskContent.dns.reverse_mapping).toBe(true)
    expect(diskContent.inbounds[0].address).toEqual(['172.19.0.1/30'])
    expect(diskContent.inbounds[0].stack).toBe('system')
    expect(diskContent.outbounds[0].domain_strategy).toBeUndefined()
    expect(diskContent.outbounds[0].tls.server_name).toBe('www.mozilla.org')
    expect(diskContent.outbounds[0].tls.reality.short_id).toBe('d2206270cdf067')
  })
})
