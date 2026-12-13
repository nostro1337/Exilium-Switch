import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import type { AppMode } from '../shared/types'
import { TitleBar } from './components/layout/TitleBar'
import { BottomDock, type AppTab } from './components/layout/BottomDock'
import { ToastProvider } from './components/ui/ToastProvider'
import { WinterSnowfall } from './components/ui/WinterAtmosphere'
import { UpdateDialog } from './components/dialogs/UpdateDialog'
import { DiagnosisDialog } from './components/dialogs/DiagnosisDialog'
import { HomeView } from './views/HomeView'
import { ProfilesView } from './views/ProfilesView'
import { LogsView } from './views/LogsView'
import { SettingsView } from './views/SettingsView'
import { useVpnStatus } from './hooks/useVpnStatus'
import { useSettings } from './hooks/useSettings'
import { useProfiles } from './hooks/useProfiles'
import { useLogs } from './hooks/useLogs'
import { useSpeedtest } from './hooks/useSpeedtest'
import { useServicesHealth } from './hooks/useServicesHealth'
import { useUpdater } from './hooks/useUpdater'
import { useWindowState } from './hooks/useWindowState'

const TAB_SHORTCUTS: Record<string, AppTab> = {
  '1': 'home',
  '2': 'profiles',
  '3': 'logs',
  '4': 'settings'
}

function AppShell() {
  const [activeTab, setActiveTab] = useState<AppTab>('home')
  const [updateDialogOpen, setUpdateDialogOpen] = useState(false)
  const [diagnosisDialogOpen, setDiagnosisDialogOpen] = useState(false)

  const { isMaximized, material, isDev } = useWindowState()
  const { status, isToggling, isSwitchingMode, toggleVpn, setMode, refreshStatus } = useVpnStatus()
  const { settings, reloadSettings, updateSettings } = useSettings()
  const currentMode: AppMode = (status.appMode || settings.appMode || 'home') as AppMode

  const { profiles, reload: reloadProfiles, selectProfile } = useProfiles(currentMode)
  const { logs, unreadErrors, clearLogs } = useLogs(activeTab === 'logs')
  const speedtest = useSpeedtest()
  const servicesHealth = useServicesHealth(
    status.isRunning,
    `${currentMode}:${status.activeProfileId || status.activeProfileName || ''}`
  )
  const updater = useUpdater()

  // Listen for native tray / notification modal triggers
  useEffect(() => {
    const unsubUpdate = window.electronAPI?.onOpenUpdateModal?.(() => {
      setDiagnosisDialogOpen(false)
      setUpdateDialogOpen(true)
    })
    const unsubDiag = window.electronAPI?.onOpenDiagnosisModal?.(() => {
      setUpdateDialogOpen(false)
      setDiagnosisDialogOpen(true)
    })
    return () => {
      unsubUpdate?.()
      unsubDiag?.()
    }
  }, [])

  // Keyboard shortcuts: Ctrl+1..4 for instant tab switching
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey) return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return
      }
      const nextTab = TAB_SHORTCUTS[e.key]
      if (nextTab) {
        e.preventDefault()
        setActiveTab(nextTab)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  const handleProfilesMutated = useCallback(async () => {
    await Promise.all([reloadProfiles(), refreshStatus()])
    reloadSettings()
  }, [reloadProfiles, refreshStatus, reloadSettings])

  const handleSwitchMode = useCallback(
    async (mode: AppMode) => {
      const res = await setMode(mode)
      await reloadProfiles(mode)
      reloadSettings()
      return res
    },
    [setMode, reloadProfiles, reloadSettings]
  )

  const handleQuickSelectProfile = useCallback(
    async (profileId: string) => {
      const res = await selectProfile(profileId)
      await refreshStatus()
      reloadSettings()
      return res
    },
    [selectProfile, refreshStatus, reloadSettings]
  )

  return (
    <div
      data-material={material}
      className="app-canvas flex flex-col h-screen w-screen text-white relative overflow-hidden select-none"
    >
      <WinterSnowfall enabled={settings.winterTheme !== false} />

      <TitleBar
        isMaximized={isMaximized}
        isDev={isDev}
        isVpnRunning={status.isRunning}
        hasUpdateBadge={updater.hasUpdateBadge}
        onOpenUpdates={() => {
          setDiagnosisDialogOpen(false)
          setUpdateDialogOpen(true)
        }}
        onOpenDiagnosis={() => {
          setUpdateDialogOpen(false)
          setDiagnosisDialogOpen(true)
        }}
      />

      {/* Main Animated Screen Area */}
      <main className="flex-1 min-h-0 relative overflow-hidden">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="h-full w-full"
          >
            {activeTab === 'home' && (
              <HomeView
                status={status}
                settings={settings}
                currentMode={currentMode}
                profiles={profiles}
                isToggling={isToggling}
                isSwitchingMode={isSwitchingMode}
                speedtestProgress={speedtest.progress}
                speedtestResult={speedtest.result}
                speedtestRunning={speedtest.isRunning}
                servicesHealth={servicesHealth.health}
                servicesChecking={servicesHealth.checking}
                onToggleVpn={toggleVpn}
                onSwitchMode={handleSwitchMode}
                onSelectProfile={handleQuickSelectProfile}
                onRunSpeedtest={speedtest.runSpeedtest}
                onCancelSpeedtest={speedtest.cancelSpeedtest}
                onCheckServices={servicesHealth.checkNow}
                onOpenProfilesTab={() => setActiveTab('profiles')}
                onOpenDiagnosis={() => setDiagnosisDialogOpen(true)}
              />
            )}

            {activeTab === 'profiles' && (
              <ProfilesView
                activeAppMode={currentMode}
                isVpnRunning={status.isRunning}
                onProfilesMutated={handleProfilesMutated}
              />
            )}

            {activeTab === 'logs' && (
              <LogsView logs={logs} onClearLogs={clearLogs} />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                settings={settings}
                currentVersion={updater.currentVersion}
                hasUpdateBadge={updater.hasUpdateBadge}
                onUpdateSettings={updateSettings}
                onOpenUpdates={() => setUpdateDialogOpen(true)}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      <BottomDock
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        unreadErrors={unreadErrors}
        winterTheme={settings.winterTheme !== false}
      />

      {/* Context Dialogs */}
      <UpdateDialog
        isOpen={updateDialogOpen}
        onClose={() => setUpdateDialogOpen(false)}
        currentVersion={updater.currentVersion}
        state={updater.state}
        updateInfo={updater.updateInfo}
        progress={updater.progress}
        errorMessage={updater.errorMessage}
        releases={updater.releases}
        releasesLoading={updater.releasesLoading}
        releasesError={updater.releasesError}
        onCheckUpdates={updater.checkForUpdates}
        onStartDownload={updater.startDownload}
        onQuitAndInstall={updater.quitAndInstall}
        onLoadReleaseNotes={updater.loadReleaseNotes}
      />

      <DiagnosisDialog
        isOpen={diagnosisDialogOpen}
        currentMode={currentMode}
        isVpnRunning={status.isRunning}
        onClose={() => setDiagnosisDialogOpen(false)}
        onApplyMode={handleSwitchMode}
      />
    </div>
  )
}

export function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  )
}

export default App
