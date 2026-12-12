import { app } from 'electron'
import crypto from 'node:crypto'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

let cachedIconsResult: { icoPath: string; pngPath: string; appData: string } | null = null

export function resetIconCache(): void {
  cachedIconsResult = null
}

export function isDevBuild(): boolean {
  if (process.env.EXILIUM_DEV_BUILD === 'true') return true
  if (process.env.NODE_ENV === 'development') return true
  try {
    if (app && !app.isPackaged) return true
  } catch {}
  const exec = (process.execPath || '').toLowerCase()
  const cwd = (process.cwd() || '').toLowerCase()
  return exec.includes('devbuild') || cwd.includes('devbuild')
}

export function getRealExePath(): string {
  if (process.env.PORTABLE_EXECUTABLE_FILE && fs.existsSync(process.env.PORTABLE_EXECUTABLE_FILE)) {
    return process.env.PORTABLE_EXECUTABLE_FILE
  }
  return process.execPath
}

export function getAppDataDir(): string {
  if (process.env.VITEST || process.env.NODE_ENV === 'test') {
    const workerId = process.env.VITEST_WORKER_ID || process.env.VITEST_POOL_ID || String(process.pid)
    const testDir = path.join(os.tmpdir(), `ExiliumSwitch-Test-${workerId}`)
    if (!fs.existsSync(testDir)) {
      fs.mkdirSync(testDir, { recursive: true })
    }
    return testDir
  }
  const isDev = isDevBuild()
  const folderName = isDev ? 'ExiliumSwitch-Dev' : 'ExiliumSwitch'
  let baseDir: string

  try {
    if (app && typeof app.getPath === 'function') {
      baseDir = app.getPath('appData')
    } else {
      baseDir = process.env.APPDATA || process.env.USERPROFILE || '.'
    }
  } catch {
    baseDir = process.env.APPDATA || process.env.USERPROFILE || '.'
  }

  const targetDir = path.join(baseDir, folderName)
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true })
  }
  return targetDir
}

export function getProfilesDir(): string {
  const dir = path.join(getAppDataDir(), 'profiles')
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  return dir
}

function isCachedIconStale(sourcePath: string, destPath: string, forceRefresh: boolean): boolean {
  if (forceRefresh || !fs.existsSync(destPath)) return true
  try {
    const destStat = fs.statSync(destPath)
    if (destStat.size <= 100) return true
    const srcStat = fs.statSync(sourcePath)
    if (srcStat.size !== destStat.size || srcStat.mtimeMs > destStat.mtimeMs) {
      return true
    }
    return false
  } catch {
    return true
  }
}

function computeShortFileHash(filePath: string): string {
  try {
    const buf = fs.readFileSync(filePath)
    return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8)
  } catch {
    return ''
  }
}

function cleanupOldVersionedIcons(appData: string, ext: '.ico' | '.png', keepFilename: string): void {
  try {
    const entries = fs.readdirSync(appData)
    for (const entry of entries) {
      if (entry === keepFilename) continue
      if (entry.startsWith('app_icon') && entry.endsWith(ext)) {
        try {
          fs.unlinkSync(path.join(appData, entry))
        } catch {}
      }
    }
  } catch {}
}

export function ensureCachedIcons(forceRefresh = false): { icoPath: string; pngPath: string } {
  const appData = getAppDataDir()
  let icoPath = path.join(appData, 'app_icon.ico')
  let pngPath = path.join(appData, 'app_icon.png')

  if (
    !forceRefresh &&
    cachedIconsResult &&
    cachedIconsResult.appData === appData &&
    fs.existsSync(cachedIconsResult.icoPath) &&
    fs.existsSync(cachedIconsResult.pngPath)
  ) {
    return { icoPath: cachedIconsResult.icoPath, pngPath: cachedIconsResult.pngPath }
  }

  try {
    const appPath = (app && typeof app.getAppPath === 'function') ? app.getAppPath() : process.cwd()
    const resPath = process.resourcesPath || process.cwd()

    const icoCandidates = [
      path.join(resPath, 'icon.ico'),
      path.join(resPath, 'assets', 'icons', 'ExiliumSwitchIcon.ico'),
      path.join(resPath, 'build', 'icon.ico'),
      path.join(appPath, 'build', 'icon.ico'),
      path.join(appPath, 'assets', 'icons', 'ExiliumSwitchIcon.ico'),
      path.resolve('build', 'icon.ico'),
      path.resolve('assets', 'icons', 'ExiliumSwitchIcon.ico')
    ]

    for (const candidate of icoCandidates) {
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).size > 100) {
          const hash = computeShortFileHash(candidate)
          const versionedName = hash ? `app_icon_${hash}.ico` : 'app_icon.ico'
          icoPath = path.join(appData, versionedName)
          if (isCachedIconStale(candidate, icoPath, forceRefresh)) {
            fs.copyFileSync(candidate, icoPath)
          }
          cleanupOldVersionedIcons(appData, '.ico', versionedName)
          break
        }
      } catch {}
    }

    const pngCandidates = [
      path.join(resPath, 'icon.png'),
      path.join(resPath, 'build', 'icon.png'),
      path.join(appPath, 'build', 'icon.png'),
      path.join(appPath, 'public', 'ExiliumIcon.png'),
      path.resolve('build', 'icon.png'),
      path.resolve('public', 'ExiliumIcon.png')
    ]

    for (const candidate of pngCandidates) {
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).size > 100) {
          const hash = computeShortFileHash(candidate)
          const versionedName = hash ? `app_icon_${hash}.png` : 'app_icon.png'
          pngPath = path.join(appData, versionedName)
          if (isCachedIconStale(candidate, pngPath, forceRefresh)) {
            fs.copyFileSync(candidate, pngPath)
          }
          cleanupOldVersionedIcons(appData, '.png', versionedName)
          break
        }
      } catch {}
    }

    if (fs.existsSync(icoPath) && fs.existsSync(pngPath)) {
      cachedIconsResult = { icoPath, pngPath, appData }
    }
  } catch (err) {
    console.error('ensureCachedIcons error:', err)
  }

  return { icoPath, pngPath }
}
