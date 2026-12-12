import fs from 'node:fs'
import path from 'node:path'
import { getAppDataDir } from '../utils/paths'

export interface SavedAdapterDns {
  interfaceAlias: string
  isDhcp: boolean
  serverAddresses: string[]
}

export interface ResidentSessionState {
  residentActive: boolean
  savedRealZone?: string
  savedDnsByAdapter?: SavedAdapterDns[]
  singboxPid?: number
  wasZapretActive?: boolean
  wasZapretService?: boolean
  updatedAt: number
}

export function getResidentStatePath(): string {
  return path.join(getAppDataDir(), 'resident-state.json')
}

export function loadResidentState(): ResidentSessionState | null {
  try {
    const filePath = getResidentStatePath()
    if (!fs.existsSync(filePath)) return null
    const raw = fs.readFileSync(filePath, 'utf-8')
    const parsed = JSON.parse(raw) as Partial<ResidentSessionState>
    if (!parsed || typeof parsed !== 'object') return null
    return {
      residentActive: Boolean(parsed.residentActive),
      savedRealZone: typeof parsed.savedRealZone === 'string' ? parsed.savedRealZone : undefined,
      savedDnsByAdapter: Array.isArray(parsed.savedDnsByAdapter) ? parsed.savedDnsByAdapter : undefined,
      singboxPid: typeof parsed.singboxPid === 'number' && parsed.singboxPid > 0 ? parsed.singboxPid : undefined,
      wasZapretActive: Boolean(parsed.wasZapretActive),
      wasZapretService: Boolean(parsed.wasZapretService),
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now()
    }
  } catch {
    return null
  }
}

export function updateResidentState(patch: Partial<ResidentSessionState>): ResidentSessionState {
  const existing = loadResidentState() || {
    residentActive: false,
    updatedAt: Date.now()
  }
  const next: ResidentSessionState = {
    ...existing,
    ...patch,
    updatedAt: Date.now()
  }

  try {
    const filePath = getResidentStatePath()
    const dir = path.dirname(filePath)
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true })
    }
    fs.writeFileSync(filePath, JSON.stringify(next, null, 2), 'utf-8')
  } catch {}

  return next
}

export function clearResidentState(): void {
  try {
    const filePath = getResidentStatePath()
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath)
    }
  } catch {}
}
