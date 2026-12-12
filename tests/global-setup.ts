import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

function cleanupTestTempDirs(): void {
  const tmpDir = os.tmpdir()
  try {
    for (const entry of fs.readdirSync(tmpDir)) {
      if (entry.startsWith('ExiliumSwitch-Test-')) {
        try {
          fs.rmSync(path.join(tmpDir, entry), { recursive: true, force: true })
        } catch {}
      }
    }
  } catch {}
}

export default function globalSetup() {
  cleanupTestTempDirs()
  return () => {
    cleanupTestTempDirs()
  }
}
