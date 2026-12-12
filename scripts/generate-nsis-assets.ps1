Add-Type -AssemblyName System.Drawing

$buildDir = Join-Path $PSScriptRoot "..\build"
$setupIco = Join-Path $PSScriptRoot "..\assets\icons\ExiliumSetupIcon.ico"
$masterPng = Join-Path $PSScriptRoot "..\build\icon.png"
$pkg = Get-Content (Join-Path $PSScriptRoot "..\package.json") -Raw | ConvertFrom-Json
$appVersion = $pkg.version

# Copy installerIcon.ico and uninstallerIcon.ico
Copy-Item -Path $setupIco -Destination (Join-Path $buildDir "installerIcon.ico") -Force
Copy-Item -Path $setupIco -Destination (Join-Path $buildDir "uninstallerIcon.ico") -Force
Write-Host "installerIcon.ico updated"

$sourceImg = [System.Drawing.Image]::FromFile($masterPng)

# Create Sidebar BMP (164 x 314)
$sbWidth = 164
$sbHeight = 314
$sbBmp = New-Object System.Drawing.Bitmap($sbWidth, $sbHeight, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$g = [System.Drawing.Graphics]::FromImage($sbBmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit

# Obsidian Fluent Dark Background
$bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(12, 12, 15))
$g.FillRectangle($bgBrush, 0, 0, $sbWidth, $sbHeight)

# Subtle Ambient Light behind Icon
$glowPath = New-Object System.Drawing.Drawing2D.GraphicsPath
$glowPath.AddEllipse(22, 42, 120, 120)
$pbg = New-Object System.Drawing.Drawing2D.PathGradientBrush($glowPath)
$pbg.CenterColor = [System.Drawing.Color]::FromArgb(32, 255, 255, 255)
$pbg.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 12, 12, 15))
$g.FillPath($pbg, $glowPath)

# Draw High-Res Master PNG Icon in Sidebar
$g.DrawImage($sourceImg, [int](($sbWidth - 68) / 2), 62, 68, 68)

# Draw Clean Minimalist Branding Typography
$fontTitle = New-Object System.Drawing.Font("Segoe UI", 12, [System.Drawing.FontStyle]::Bold)
$fontSub = New-Object System.Drawing.Font("Segoe UI", 7.5, [System.Drawing.FontStyle]::Regular)
$fontVer = New-Object System.Drawing.Font("Segoe UI", 7, [System.Drawing.FontStyle]::Regular)

$textBrushWhite = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(245, 245, 247))
$textBrushGray = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(150, 150, 160))
$textBrushMuted = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(95, 95, 108))

$sf = New-Object System.Drawing.StringFormat
$sf.Alignment = [System.Drawing.StringAlignment]::Center

$g.DrawString("EXILIUM", $fontTitle, $textBrushWhite, [float]($sbWidth / 2), 146, $sf)
$g.DrawString("SWITCH", $fontTitle, $textBrushWhite, [float]($sbWidth / 2), 166, $sf)
$g.DrawString("v$appVersion • Exilium Switch", $fontSub, $textBrushGray, [float]($sbWidth / 2), 196, $sf)
$g.DrawString("by Nostro", $fontVer, $textBrushMuted, [float]($sbWidth / 2), 290, $sf)

$sidebarPath = Join-Path $buildDir "installerSidebar.bmp"
$unsidebarPath = Join-Path $buildDir "uninstallerSidebar.bmp"
$sbBmp.Save($sidebarPath, [System.Drawing.Imaging.ImageFormat]::Bmp)
$sbBmp.Save($unsidebarPath, [System.Drawing.Imaging.ImageFormat]::Bmp)
Write-Host "Saved installerSidebar.bmp and uninstallerSidebar.bmp"

$g.Dispose()
$sbBmp.Dispose()

# Create Header BMP (150 x 57)
$hWidth = 150
$hHeight = 57
$hBmp = New-Object System.Drawing.Bitmap($hWidth, $hHeight, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$gh = [System.Drawing.Graphics]::FromImage($hBmp)
$gh.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$gh.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$gh.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

$gh.FillRectangle($bgBrush, 0, 0, $hWidth, $hHeight)
$gh.DrawImage($sourceImg, [int]($hWidth - 44), [int](($hHeight - 34) / 2), 34, 34)

$headerPath = Join-Path $buildDir "installerHeader.bmp"
$hBmp.Save($headerPath, [System.Drawing.Imaging.ImageFormat]::Bmp)
Write-Host "Saved installerHeader.bmp"

$gh.Dispose()
$hBmp.Dispose()
$sourceImg.Dispose()

Write-Host "NSIS styling assets generated successfully!"
