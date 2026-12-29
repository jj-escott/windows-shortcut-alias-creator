const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const SHORTCUT_DIR = 'C:\\_LOCALdata\\shortcuts';
const MAX_TARGET_LENGTH = 4096;

class ServiceError extends Error {
  constructor(message, status, requiresOverwrite = false) {
    super(message);
    this.status = status;
    this.requiresOverwrite = requiresOverwrite;
  }
}

function runPowerShell(script) {
  return new Promise((resolve, reject) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-Command', '-']);
    let stdout = '';
    let stderr = '';

    ps.stdout.on('data', data => { stdout += data.toString(); });
    ps.stderr.on('data', data => { stderr += data.toString(); });
    ps.on('error', reject);
    ps.on('close', code => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(stderr || `PowerShell exited with code ${code}`));
    });

    ps.stdin.write(script);
    ps.stdin.end();
  });
}

// PowerShell single-quoted literals preserve backslashes and escape apostrophes by doubling them.
function psString(value) {
  return `'${String(value ?? '').replace(/'/g, "''")}'`;
}

function getClipboard() {
  return runPowerShell('Get-Clipboard');
}

async function getShortcutInventory() {
  fs.mkdirSync(SHORTCUT_DIR, { recursive: true });
  const script = `
    $ErrorActionPreference = 'Stop'
    $sh = New-Object -ComObject WScript.Shell
    Get-ChildItem -LiteralPath ${psString(SHORTCUT_DIR)} -Filter '*.lnk' -File | ForEach-Object {
      $shortcut = $sh.CreateShortcut($_.FullName)
      [PSCustomObject]@{
        Name = $_.Name
        Target = $shortcut.TargetPath
        Arguments = $shortcut.Arguments
      }
    } | ConvertTo-Json -Compress
  `;
  const output = await runPowerShell(script);
  if (!output) return { launchers: [], existingAliases: [], shortcuts: [] };

  let raw;
  try {
    raw = JSON.parse(output);
  } catch (error) {
    console.error('Error parsing JSON from shortcuts scan:', error);
    throw new Error('Could not read the existing shortcuts.');
  }
  if (raw === null) return { launchers: [], existingAliases: [], shortcuts: [] };
  const list = Array.isArray(raw) ? raw : [raw];
  if (!list.every(item => item && typeof item === 'object')) {
    throw new Error('Shortcut scan returned an unexpected response.');
  }

  const counts = {};
  list.forEach(item => {
    const target = item.Target || '';
    if (target.toLowerCase().endsWith('.exe')) {
      counts[target] = (counts[target] || 0) + 1;
    }
  });

  const launchers = Object.keys(counts).map(targetPath => {
    const parts = targetPath.split('\\');
    return {
      path: targetPath,
      name: parts[parts.length - 1],
      count: counts[targetPath]
    };
  }).sort((a, b) => b.count - a.count);

  const existingAliases = list.map(item => {
    const name = item.Name || '';
    return name.toLowerCase().endsWith('.lnk')
      ? name.slice(0, -4).toLowerCase()
      : name.toLowerCase();
  }).filter(Boolean);

  const shortcuts = list.map(item => ({
    name: item.Name || '',
    target: item.Target || '',
    arguments: item.Arguments || ''
  })).sort((a, b) => a.name.localeCompare(b.name));

  return { launchers, existingAliases, shortcuts };
}

function normalizeAlias(input) {
  if (typeof input !== 'string') return null;
  let alias = input.trim();
  if (alias.toLowerCase().endsWith('.lnk')) alias = alias.slice(0, -4);
  if (!/^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/i.test(alias)) return null;
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(alias)) return null;
  return alias.toLowerCase();
}

function isValidTarget(target) {
  return typeof target === 'string' &&
    target.trim().length > 0 &&
    target.length <= MAX_TARGET_LENGTH &&
    !/[\u0000-\u001f\u007f]/.test(target);
}

function isValidExecutablePath(value) {
  return typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= MAX_TARGET_LENGTH &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

function isValidShortcutName(name) {
  return typeof name === 'string' &&
    name.toLowerCase().endsWith('.lnk') &&
    normalizeAlias(name) !== null;
}

async function createShortcut(data) {
  const name = normalizeAlias(data?.name);
  const target = typeof data?.target === 'string' ? data.target.trim() : '';
  if (!name || !isValidTarget(target)) {
    throw new ServiceError('Enter a valid shortcut alias and target URL or path.', 400);
  }

  fs.mkdirSync(SHORTCUT_DIR, { recursive: true });
  const shortcutFile = path.join(SHORTCUT_DIR, `${name}.lnk`);
  if (fs.existsSync(shortcutFile) && data.overwrite !== true) {
    throw new ServiceError(
      'This alias already exists. Confirm overwrite to continue.',
      409,
      true
    );
  }

  let launcherPath = null;
  let argumentsString = null;
  if (data.launcher === 'chrome') {
    launcherPath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    argumentsString = target;
  } else if (data.launcher === 'edge') {
    launcherPath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    argumentsString = target;
  } else if (data.launcher === 'custom') {
    if (!isValidExecutablePath(data.customLauncher)) {
      throw new ServiceError('Enter a valid custom executable path.', 400);
    }
    launcherPath = data.customLauncher.trim();
    argumentsString = target;
  } else if (data.launcher !== 'direct') {
    throw new ServiceError('Choose a supported launcher.', 400);
  }

  if (launcherPath && !fs.existsSync(launcherPath)) {
    throw new ServiceError(`Launcher executable was not found: ${launcherPath}`, 400);
  }

  const script = `
    $ErrorActionPreference = 'Stop'
    $sh = New-Object -ComObject WScript.Shell
    $lnk = $sh.CreateShortcut(${psString(shortcutFile)})
    ${launcherPath ? `
      $lnk.TargetPath = ${psString(launcherPath)}
      $lnk.Arguments = ${psString(argumentsString)}
    ` : `
      $lnk.TargetPath = ${psString(target)}
    `}
    $lnk.Save()
  `;
  try {
    await runPowerShell(script);
  } catch (error) {
    throw new ServiceError(`Could not create shortcut: ${error.message}`, 500);
  }
  return { name };
}

async function renameShortcut(oldName, newNameInput) {
  const newName = normalizeAlias(newNameInput);
  if (!isValidShortcutName(oldName) || !newName) {
    throw new ServiceError('Enter valid existing and new shortcut aliases.', 400);
  }
  const source = path.join(SHORTCUT_DIR, oldName);
  const destination = path.join(SHORTCUT_DIR, `${newName}.lnk`);
  if (!fs.existsSync(source)) {
    throw new ServiceError('The shortcut no longer exists.', 404);
  }
  if (oldName.toLowerCase() === `${newName}.lnk`.toLowerCase()) return { success: true };
  if (fs.existsSync(destination)) {
    throw new ServiceError('A shortcut with that alias already exists.', 409);
  }
  try {
    await fs.promises.rename(source, destination);
  } catch (error) {
    throw new ServiceError(`Could not rename shortcut: ${error.message}`, 500);
  }
  return { success: true };
}

async function deleteShortcut(name) {
  if (!isValidShortcutName(name)) {
    throw new ServiceError('Enter a valid shortcut alias.', 400);
  }
  try {
    await fs.promises.unlink(path.join(SHORTCUT_DIR, name));
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new ServiceError('The shortcut no longer exists.', 404);
    }
    throw new ServiceError(`Could not delete shortcut: ${error.message}`, 500);
  }
  return { success: true };
}

module.exports = {
  ServiceError,
  createShortcut,
  deleteShortcut,
  getClipboard,
  getShortcutInventory,
  isValidExecutablePath,
  isValidShortcutName,
  isValidTarget,
  normalizeAlias,
  renameShortcut
};
