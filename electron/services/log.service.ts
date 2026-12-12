import { app, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { getAppDataDir, isDevBuild } from '../utils/paths'
import { getTimezoneOffsetMinutes } from '../../shared/timezones'
import type { LogEntry, LogType, LogCategory } from '../../shared/types'

type LogListener = (entry: LogEntry) => void

export class LogService {
  private static instance: LogService
  private buffer: LogEntry[] = []
  private nextLogId = 1
  private readonly maxBufferSize = 1500
  private readonly maxSessionFileBytes = 5 * 1024 * 1024 // 5 MB cap per session log
  private readonly maxSessionFiles = 15
  private sessionBytesWritten = 0
  private listeners: Set<LogListener> = new Set()
  private sessionFilePath: string | null = null
  private logStream: fs.WriteStream | null = null
  private displayOffsetMinutes: number = -new Date().getTimezoneOffset()
  private lastCoreErrorMessage = ''
  private lastCoreErrorAt = 0

  private constructor() {}

  public static getInstance(): LogService {
    if (!LogService.instance) {
      LogService.instance = new LogService()
    }
    return LogService.instance
  }

  /**
   * Lock log display timestamps to the user's real UTC offset so switching Windows timezone
   * during VPN protection never causes timestamps to jump backwards or forwards.
   */
  public setDisplayTimezone(tzId: string | undefined): void {
    const offset = getTimezoneOffsetMinutes(tzId)
    if (offset !== null) {
      this.displayOffsetMinutes = offset
    }
  }

  public formatTimestamp(nowMs = Date.now()): string {
    const shifted = new Date(nowMs + this.displayOffsetMinutes * 60_000)
    const hh = String(shifted.getUTCHours()).padStart(2, '0')
    const mm = String(shifted.getUTCMinutes()).padStart(2, '0')
    const ss = String(shifted.getUTCSeconds()).padStart(2, '0')
    return `${hh}:${mm}:${ss}`
  }

  public initSessionFile(): string {
    if (this.sessionFilePath) return this.sessionFilePath

    try {
      const appData = getAppDataDir()
      const logsDir = path.join(appData, 'logs')
      if (!fs.existsSync(logsDir)) {
        fs.mkdirSync(logsDir, { recursive: true })
      }

      this.pruneOldSessionLogs(logsDir)

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
      this.sessionFilePath = path.join(logsDir, `exilium-session-${timestamp}.log`)

      const isDev = isDevBuild()
      const version = (app && typeof app.getVersion === 'function') ? app.getVersion() : '2.0.0'
      const sessionStart = new Date().toISOString()
      const modeBadge = isDev ? ' [DEV BUILD]' : ''
      const header = `=== EXILIUM SWITCH v${version}${modeBadge} SESSION STARTED [${sessionStart}] ===\n`

      fs.writeFileSync(this.sessionFilePath, header, 'utf-8')
      this.sessionBytesWritten = Buffer.byteLength(header, 'utf-8')
      this.openWriteStream(this.sessionFilePath)
      return this.sessionFilePath
    } catch (err) {
      console.error('Failed to init live session log file:', err)
      return ''
    }
  }

  private openWriteStream(filePath: string): void {
    try {
      if (this.logStream) {
        const old = this.logStream
        this.logStream = null
        old.removeAllListeners()
        old.destroy()
      }
      this.logStream = fs.createWriteStream(filePath, { flags: 'a', encoding: 'utf-8' })
      this.logStream.on('error', (err) => {
        console.error('Session log stream error:', err)
        this.logStream = null
      })
    } catch {
      this.logStream = null
    }
  }

  public pruneOldSessionLogs(logsDir: string, keepCount = this.maxSessionFiles - 1): number {
    try {
      if (!fs.existsSync(logsDir)) return 0
      const sessionFiles = fs
        .readdirSync(logsDir)
        .filter(f => /^exilium-session-.*\.log$/i.test(f))
        .map(name => {
          const fullPath = path.join(logsDir, name)
          let mtimeMs = 0
          try {
            mtimeMs = fs.statSync(fullPath).mtimeMs
          } catch {}
          return { name, fullPath, mtimeMs }
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs)

      let deleted = 0
      for (const file of sessionFiles.slice(Math.max(0, keepCount))) {
        try {
          fs.unlinkSync(file.fullPath)
          deleted++
        } catch {}
      }
      return deleted
    } catch {
      return 0
    }
  }

  public closeSessionFile(): void {
    if (this.logStream) {
      const old = this.logStream
      this.logStream = null
      try {
        old.removeAllListeners()
        old.end()
      } catch {}
    }
  }

  public addListener(listener: LogListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private writeLineToDisk(time: string, category: LogCategory, type: LogType, text: string): void {
    try {
      if (!this.sessionFilePath) {
        this.initSessionFile()
      }
      const catBadge = `[${category.toUpperCase().padEnd(8)}]`
      const typeBadge = `[${type.toUpperCase().padEnd(4)}]`
      const line = `[${time}] ${catBadge} ${typeBadge} ${text}\n`
      const lineBytes = Buffer.byteLength(line, 'utf-8')

      // Rotate session log file safely once it exceeds 5 MB
      if (this.sessionFilePath && this.sessionBytesWritten + lineBytes > this.maxSessionFileBytes) {
        try {
          if (this.logStream) {
            const old = this.logStream
            this.logStream = null
            old.removeAllListeners()
            old.destroy()
          }
          const rotHeader = `=== LOG ROTATED [${new Date().toISOString()}] (5 MB limit) ===\n`
          fs.writeFileSync(this.sessionFilePath, rotHeader, 'utf-8')
          this.sessionBytesWritten = Buffer.byteLength(rotHeader, 'utf-8')
          this.openWriteStream(this.sessionFilePath)
        } catch {}
      }

      if (this.logStream) {
        this.logStream.write(line)
        this.sessionBytesWritten += lineBytes
      } else if (this.sessionFilePath) {
        fs.appendFileSync(this.sessionFilePath, line, 'utf-8')
        this.sessionBytesWritten += lineBytes
      }
    } catch {}
  }

  /**
   * Write technical telemetry strictly to the disk session file without polluting the UI event journal.
   */
  public writeTechnicalLog(text: string, type: LogType = 'dev', category: LogCategory = 'traffic'): void {
    const time = this.formatTimestamp()
    this.writeLineToDisk(time, category, type, text)
  }

  public addLog(text: string, type: LogType = 'info', customCategory?: LogCategory): LogEntry {
    const time = this.formatTimestamp()

    let category: LogCategory = customCategory || 'system'
    const lower = text.toLowerCase()

    if (!customCategory) {
      if (type === 'error' || type === 'warn' || lower.includes('error') || lower.includes('ошибка') || lower.includes('fatal') || lower.includes('panic:')) {
        category = 'error'
      } else if (
        lower.includes('защит') ||
        lower.includes('маскировк') ||
        lower.includes('геолокац') ||
        lower.includes('часовой пояс') ||
        lower.includes('утечк') ||
        lower.includes('dns') ||
        lower.includes('resident') ||
        lower.includes('shield') ||
        lower.includes('lfsvc') ||
        lower.includes('timezone') ||
        lower.includes('wintun')
      ) {
        category = 'security'
      } else if (
        lower.includes('inbound') ||
        lower.includes('outbound') ||
        lower.includes('router:') ||
        lower.includes('match[') ||
        lower.includes('sniff') ||
        lower.includes('sing-box')
      ) {
        category = 'traffic'
      }
    }

    const entry: LogEntry = { id: this.nextLogId++, time, text, type, category }

    this.buffer.push(entry)
    if (this.buffer.length > this.maxBufferSize) {
      this.buffer.shift()
    }

    this.writeLineToDisk(time, category, type, text)

    for (const listener of this.listeners) {
      try {
        listener(entry)
      } catch (err) {
        console.error('Log listener error:', err)
      }
    }

    return entry
  }

  public getRecentLogs(): LogEntry[] {
    return [...this.buffer]
  }

  public clearLogs(): void {
    this.buffer = []
  }

  /**
   * Translates critical sing-box kernel errors into concise, user-friendly Russian messages.
   * Returns null for noisy routine traffic/packet lines (which stay on disk only).
   */
  public translateCriticalSingBoxError(cleanLine: string): string | null {
    const lower = cleanLine.toLowerCase()

    if (lower.includes('permission denied') || lower.includes('access is denied') || lower.includes('wintun') || lower.includes('create tun')) {
      return 'Ядро VPN не смогло создать сетевой интерфейс — запустите приложение от имени администратора.'
    }
    if (lower.includes('decode config') || lower.includes('invalid') && lower.includes('config') || lower.includes('unknown field')) {
      return 'Конфигурация профиля повреждена или устарела. Попробуйте переимпортировать профиль.'
    }
    if (lower.includes('handshake') || lower.includes('tls') && lower.includes('failed') || lower.includes('reality')) {
      return 'Не удалось выполнить защищённое рукопожатие с сервером — проверьте интернет и точность системных часов.'
    }
    if (lower.includes('bind:') || lower.includes('address already in use')) {
      return 'Порт уже занят другим приложением или копией VPN. Запустите «Диагностику устройства».'
    }
    if (lower.includes('fatal') || lower.includes('panic:')) {
      return 'Критическая ошибка ядра VPN — подробности сохранены в папке логов.'
    }

    return null
  }

  public parseSingBoxLine(rawLine: string): LogEntry {
    // Strip ANSI escape sequences emitted by sing-box console logger
    const line = rawLine.replace(/\x1b\[[0-9;]*m/g, '').trim()
    const lower = line.toLowerCase()
    let type: LogType = 'info'
    let category: LogCategory = 'traffic'

    if (line.includes('ERROR') || line.includes('FATAL') || line.includes('[ERR]') || lower.includes('panic:')) {
      type = 'error'
      category = 'error'
    } else if (line.includes('WARN') || line.includes('[WARN]')) {
      type = 'warn'
      category = 'error'
    } else if (line.includes('DEBUG') || line.includes('TRACE')) {
      type = 'dev'
    } else if (lower.includes('started') || lower.includes('connected') || lower.includes('ready')) {
      type = 'success'
      category = 'system'
    }

    // Clean timestamp prefixes if sing-box already outputs them
    const cleanText = line.replace(/^\[.*?\]\s*/, '') || line
    const time = this.formatTimestamp()

    // Always write the full raw technical sing-box line to the disk session log
    this.writeLineToDisk(time, category, type, `[sing-box] ${cleanText}`)

    // Keep UI journal strictly clean: surface only deduplicated, translated critical kernel errors
    if (type === 'error') {
      const friendly = this.translateCriticalSingBoxError(cleanText)
      const now = Date.now()
      if (friendly && (friendly !== this.lastCoreErrorMessage || now - this.lastCoreErrorAt > 5000)) {
        this.lastCoreErrorMessage = friendly
        this.lastCoreErrorAt = now
        const uiEntry: LogEntry = { id: this.nextLogId++, time, text: friendly, type: 'error', category: 'error' }
        this.buffer.push(uiEntry)
        if (this.buffer.length > this.maxBufferSize) {
          this.buffer.shift()
        }
        for (const listener of this.listeners) {
          try {
            listener(uiEntry)
          } catch (err) {
            console.error('Log listener error:', err)
          }
        }
      }
    }

    return { id: this.nextLogId++, time, text: cleanText, type, category }
  }

  public exportLogs(): { success: boolean; savedPath?: string; error?: string } {
    try {
      const appData = getAppDataDir()
      const logsDir = path.join(appData, 'logs')
      if (!fs.existsSync(logsDir)) {
        fs.mkdirSync(logsDir, { recursive: true })
      }

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
      const savedPath = path.join(logsDir, `exilium-session-${timestamp}.log`)
      const version = (app && typeof app.getVersion === 'function') ? app.getVersion() : '2.0.0'
      const sessionStart = new Date().toISOString()
      const header = `=== EXILIUM SWITCH v${version} SESSION EXPORT [${sessionStart}] ===\n`
      const content = header + this.buffer.map(l => `[${l.time}] [${l.type.toUpperCase().padEnd(3)}] ${l.text}`).join('\n')

      fs.writeFileSync(savedPath, content, 'utf-8')
      return { success: true, savedPath }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      return { success: false, error: message }
    }
  }

  public openLogsFolder(): void {
    const appData = getAppDataDir()
    const logsDir = path.join(appData, 'logs')
    if (!fs.existsSync(logsDir)) {
      fs.mkdirSync(logsDir, { recursive: true })
    }
    if (shell && typeof shell.openPath === 'function') {
      shell.openPath(logsDir).catch(console.error)
    }
  }
}
