import { describe, it, expect, beforeEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

import { ensureCachedIcons, getAppDataDir, getProfilesDir, getRealExePath } from '../../electron/utils/paths'

describe('Path Utilities Full Branch Coverage', () => {
  it('should test existing icon caching branches', () => {
    const appData = getAppDataDir()
    const icoPath = path.join(appData, 'app_icon.ico')
    const pngPath = path.join(appData, 'app_icon.png')

    // Create dummy icons so fs.existsSync(icoPath) and (pngPath) return true
    fs.mkdirSync(appData, { recursive: true })
    fs.writeFileSync(icoPath, 'DUMMY_ICO')
    fs.writeFileSync(pngPath, 'DUMMY_PNG')

    const icons = ensureCachedIcons(true)
    expect(path.dirname(icons.icoPath)).toBe(appData)
    expect(path.basename(icons.icoPath)).toMatch(/^app_icon(?:_[0-9a-f]{8})?\.ico$/)
    expect(path.dirname(icons.pngPath)).toBe(appData)
    expect(path.basename(icons.pngPath)).toMatch(/^app_icon(?:_[0-9a-f]{8})?\.png$/)
    expect(fs.existsSync(icons.icoPath)).toBe(true)
    expect(fs.existsSync(icons.pngPath)).toBe(true)

    // Test getProfilesDir creating folder if missing
    const profilesDir = getProfilesDir()
    expect(fs.existsSync(profilesDir)).toBe(true)

    // Test getRealExePath
    const exe = getRealExePath()
    expect(exe).toBeDefined()
  })
})
