const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

exports.default = async function (context) {
  if (context.electronPlatformName !== 'win32') return;

  const appOutDir = context.appOutDir;
  const exePath = path.join(appOutDir, 'Exilium Switch.exe');
  const iconPath = path.resolve(__dirname, '../build/icon.ico');
  const version = context.packager?.appInfo?.version || '2.0.6';

  // Ensure app-update.yml exists in resources
  const updateYmlSource = path.resolve(__dirname, '../build/app-update.yml');
  const updateYmlDest = path.join(appOutDir, 'resources/app-update.yml');
  if (fs.existsSync(updateYmlSource)) {
    fs.copyFileSync(updateYmlSource, updateYmlDest);
    console.log(`[afterPack] Ensured app-update.yml in ${updateYmlDest}`);
  }

  // Ensure icon.ico and icon.png exist in resources for runtime
  const resDir = path.join(appOutDir, 'resources');
  if (!fs.existsSync(resDir)) fs.mkdirSync(resDir, { recursive: true });
  const iconIcoSrc = path.resolve(__dirname, '../build/icon.ico');
  const iconPngSrc = path.resolve(__dirname, '../build/icon.png');
  if (fs.existsSync(iconIcoSrc)) fs.copyFileSync(iconIcoSrc, path.join(resDir, 'icon.ico'));
  if (fs.existsSync(iconPngSrc)) fs.copyFileSync(iconPngSrc, path.join(resDir, 'icon.png'));
  for (const trayName of ['tray-icon.png', 'tray-icon-16.png', 'tray-icon-20.png', 'tray-icon-24.png', 'tray-icon-32.png', 'tray-icon-48.png']) {
    const src = path.resolve(__dirname, '../build', trayName);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(resDir, trayName));
  }

  // Find rcedit-x64.exe (prefer local node_modules/rcedit over ephemeral electron-builder cache)
  const localRcedit = path.resolve(__dirname, '../node_modules/rcedit/bin/rcedit-x64.exe');
  let rceditPath = fs.existsSync(localRcedit) ? localRcedit : null;

  if (!rceditPath) {
    const cacheBase = path.join(process.env.LOCALAPPDATA || '', 'electron-builder/Cache');
    function findRcedit(dir) {
      if (!fs.existsSync(dir)) return null;
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          const found = findRcedit(full);
          if (found) return found;
        } else if (entry.name === 'rcedit-x64.exe') {
          return full;
        }
      }
      return null;
    }
    rceditPath = findRcedit(cacheBase);
  }

  if (!rceditPath || !fs.existsSync(exePath)) {
    throw new Error(`[afterPack] Required rcedit (${rceditPath}) or exe (${exePath}) not found! Refusing to ship unpatched executable without requireAdministrator manifest.`);
  }

  console.log(`[afterPack] Patching icon, manifest (requireAdministrator), and metadata on ${exePath} using ${rceditPath}...`);
  const rceditArgs = [
    exePath,
    '--set-icon', iconPath,
    '--set-requested-execution-level', 'requireAdministrator',
    '--set-version-string', 'FileDescription', 'Exilium Switch',
    '--set-version-string', 'ProductName', 'Exilium Switch',
    '--set-version-string', 'CompanyName', 'Nostro',
    '--set-version-string', 'LegalCopyright', 'Copyright © 2026 Nostro',
    '--set-version-string', 'OriginalFilename', 'Exilium Switch.exe',
    '--set-version-string', 'InternalName', 'Exilium Switch',
    '--set-product-version', version,
    '--set-file-version', version
  ];

  let patched = false;
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      execFileSync(rceditPath, rceditArgs, { stdio: 'inherit' });
      patched = true;
      console.log(`[afterPack] Successfully patched Exilium Switch.exe (attempt ${attempt})!`);
      break;
    } catch (err) {
      lastErr = err;
      console.warn(`[afterPack] rcedit attempt ${attempt} failed: ${err.message}. Retrying...`);
      await new Promise(r => setTimeout(r, 600));
    }
  }
  if (!patched) {
    throw new Error(`[afterPack] Failed to patch Exilium Switch.exe after 3 attempts: ${lastErr?.message}`);
  }
};
