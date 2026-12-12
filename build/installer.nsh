; Exilium Switch NSIS Custom Script
; Modern Dark Minimalist Theme & Windows 10/11 Integration

!macro customInit
  ; Ensure background VPN core is stopped before extracting or replacing files
  nsExec::ExecToLog 'taskkill /F /IM sing-box.exe'
!macroend

!macro customInstall
  DetailPrint "Configuring Exilium Switch Windows AUMID..."

  ; Clean up legacy pre-2.0.0 AUMID key and register unified AppUserModelID
  DeleteRegKey HKCU "Software\Classes\AppUserModelId\Exilium Switch"
  WriteRegStr HKCU "Software\Classes\AppUserModelId\com.nostro.exiliumswitch" "DisplayName" "Exilium Switch"
  WriteRegStr HKCU "Software\Classes\AppUserModelId\com.nostro.exiliumswitch" "IconUri" "$INSTDIR\Exilium Switch.exe,0"

  ; Notify Windows Shell to refresh Desktop / Start Menu / Taskbar icon cache immediately
  System::Call 'shell32.dll::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro customUnInstall
  nsExec::ExecToLog 'taskkill /F /IM sing-box.exe'
  Delete "$SMPROGRAMS\Exilium Switch.lnk"
  Delete "$DESKTOP\Exilium Switch.lnk"
  DeleteRegKey HKCU "Software\Classes\AppUserModelId\com.nostro.exiliumswitch"
  DeleteRegKey HKCU "Software\Classes\AppUserModelId\Exilium Switch"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Exilium Switch"
  nsExec::ExecToLog 'schtasks /Delete /TN "ExiliumSwitch" /F'
!macroend
