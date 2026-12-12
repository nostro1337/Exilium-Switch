param(
    [string]$TargetDir = "release/DevBuild/win-unpacked"
)

$rcedit = $null
$exe = Join-Path $PSScriptRoot "..\$TargetDir\Exilium Switch.exe"
$icon = Join-Path $PSScriptRoot "..\build\icon.ico"

# Search for rcedit anywhere in electron-builder Cache
$cachePath = Join-Path $env:LOCALAPPDATA "electron-builder\Cache"
if (Test-Path $cachePath) {
    $found = Get-ChildItem -Path $cachePath -Filter "rcedit-x64.exe" -Recurse -File | Select-Object -First 1
    if ($found) { $rcedit = $found.FullName }
}

$pkg = Get-Content (Join-Path $PSScriptRoot "..\package.json") -Raw | ConvertFrom-Json
$appVersion = $pkg.version

# Ensure app-update.yml exists in resources
$updateYmlSource = Join-Path $PSScriptRoot "..\build\app-update.yml"
$updateYmlDest = Join-Path $PSScriptRoot "..\$TargetDir\resources\app-update.yml"
if (Test-Path $updateYmlSource) {
    $resDir = Split-Path $updateYmlDest -Parent
    if (-not (Test-Path $resDir)) { New-Item -ItemType Directory -Path $resDir -Force | Out-Null }
    Copy-Item $updateYmlSource $updateYmlDest -Force
    Write-Host "Ensured app-update.yml is in $updateYmlDest"
}

if ((Test-Path $rcedit) -and (Test-Path $exe)) {
    Write-Host "Patching PE metadata on $exe for version $appVersion..."
    $maxAttempts = 5
    $attempt = 1
    $success = $false
    while ($attempt -le $maxAttempts -and -not $success) {
        & $rcedit $exe `
            --set-icon $icon `
            --set-requested-execution-level "requireAdministrator" `
            --set-version-string "FileDescription" "Exilium Switch" `
            --set-version-string "ProductName" "Exilium Switch" `
            --set-version-string "CompanyName" "Nostro" `
            --set-version-string "LegalCopyright" "Copyright © 2026 Nostro" `
            --set-version-string "OriginalFilename" "Exilium Switch.exe" `
            --set-version-string "InternalName" "Exilium Switch" `
            --set-product-version $appVersion `
            --set-file-version $appVersion
        if ($LASTEXITCODE -eq 0) {
            $success = $true
            Write-Host "rcedit completed successfully on attempt $attempt."
            try {
                Add-Type -Namespace Win32Shell -Name Notify -MemberDefinition '[DllImport("shell32.dll")] public static extern void SHChangeNotify(uint wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);' -ErrorAction SilentlyContinue
                [Win32Shell.Notify]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)
                Write-Host "Windows Shell icon cache notified (SHCNE_ASSOCCHANGED)."
            } catch {}
        } else {
            Write-Host "rcedit attempt $attempt failed with code $LASTEXITCODE. Retrying in 500ms..."
            Start-Sleep -Milliseconds 500
            $attempt++
        }
    }
    if (-not $success) {
        Write-Error "rcedit failed after $maxAttempts attempts."
    }
} else {
    Write-Host "rcedit ($rcedit) or exe ($exe) not found!"
}
