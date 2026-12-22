import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const detectionCache = new Map();
let cachedWinExtraDirs = null;
let cachedAppxPackages = null;

export function clearDetectionCache() {
  detectionCache.clear();
  cachedWinExtraDirs = null;
  cachedAppxPackages = null;
}

const KNOWN_VENDOR_HINTS = {
  codex: ['codex', 'openai', 'chatgpt'],
  claude: ['claude', 'anthropic'],
  gemini: ['gemini', 'google'],
  agy: ['agy', 'antigravity'],
  ollama: ['ollama']
};

function isReadableFile(filePath) {
  try {
    return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function safeReadDir(dirPath) {
  try {
    return fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
}

function getCandidateNames(command) {
  const isWin = process.platform === 'win32';
  const trimmed = command.trim();
  if (!isWin) return [trimmed];

  if (/\.[a-z0-9]+$/i.test(trimmed)) {
    return [trimmed];
  }
  // Prefer native .exe over .cmd/.bat shims when both exist
  return [`${trimmed}.exe`, `${trimmed}.cmd`, `${trimmed}.bat`, `${trimmed}.com`];
}

function findInDirectory(dir, candidateNames) {
  if (!dir) return null;
  for (const name of candidateNames) {
    const full = path.join(dir, name);
    if (isReadableFile(full)) {
      return full;
    }
  }
  return null;
}

/**
 * Recursively searches up to `maxDepth` inside a directory for any filename in `candidateSet` (lowercase).
 */
function searchDirLimited(rootDir, candidateLowerSet, maxDepth = 3) {
  if (!rootDir) return null;
  const queue = [{ dir: rootDir, depth: 0 }];

  while (queue.length > 0) {
    const { dir, depth } = queue.shift();
    const entries = safeReadDir(dir);

    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isFile() && candidateLowerSet.has(entry.name.toLowerCase())) {
        return full;
      }
      if (entry.isDirectory() && depth < maxDepth) {
        // Skip huge irrelevant directories
        const lower = entry.name.toLowerCase();
        if (lower === 'node_modules' || lower === '.git' || lower === 'locales' || lower === 'cache') {
          continue;
        }
        queue.push({ dir: full, depth: depth + 1 });
      }
    }
  }

  return null;
}

function readWindowsRegistryPathDirs() {
  if (process.platform !== 'win32') return [];
  const dirs = [];
  const keys = [
    ['HKCU\\Environment', 'Path'],
    ['HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', 'Path']
  ];
  for (const [key, valueName] of keys) {
    try {
      const out = execFileSync('reg', ['query', key, '/v', valueName], {
        encoding: 'utf8',
        timeout: 1500,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore']
      });
      const match = out.match(/Path\s+REG_(?:EXPAND_)?SZ\s+(.+)/i);
      if (match && match[1]) {
        const expanded = match[1]
          .trim()
          .replace(/%([^%]+)%/g, (_m, varName) => process.env[varName] || `%${varName}%`);
        for (const p of expanded.split(';').map((s) => s.trim()).filter(Boolean)) {
          dirs.push(p);
        }
      }
    } catch {
      // ignore if registry unavailable or restricted
    }
  }
  return dirs;
}

function queryWindowsAppPathsRegistry(command) {
  if (process.platform !== 'win32') return null;
  const exeName = /\.[a-z0-9]+$/i.test(command) ? command : `${command}.exe`;
  const roots = [
    `HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exeName}`,
    `HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exeName}`
  ];

  for (const regPath of roots) {
    try {
      const out = execFileSync('reg', ['query', regPath, '/ve'], {
        encoding: 'utf8',
        timeout: 1500,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore']
      });
      const match = out.match(/REG_(?:EXPAND_)?SZ\s+(.+)/i);
      if (match && match[1]) {
        const cleaned = match[1].trim().replace(/^"(.*)"$/, '$1');
        if (isReadableFile(cleaned)) {
          return cleaned;
        }
      }
    } catch {
      // not registered
    }
  }
  return null;
}

function getWindowsExtraSearchDirs() {
  if (cachedWinExtraDirs) return cachedWinExtraDirs;

  const home = process.env.USERPROFILE || os.homedir();
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const programData = process.env.ProgramData || 'C:\\ProgramData';

  const baseDirs = [
    // Package managers & developer toolchains
    path.join(appData, 'npm'),
    path.join(localAppData, 'pnpm'),
    path.join(localAppData, 'Yarn', 'bin'),
    path.join(appData, 'Yarn', 'bin'),
    path.join(home, '.bun', 'bin'),
    path.join(home, '.volta', 'bin'),
    path.join(home, '.local', 'bin'),
    path.join(home, '.cargo', 'bin'),
    path.join(home, 'scoop', 'shims'),
    path.join(programData, 'chocolatey', 'bin'),
    path.join(localAppData, 'Microsoft', 'WinGet', 'Links'),
    path.join(localAppData, 'Microsoft', 'WindowsApps'),
    ...readWindowsRegistryPathDirs()
  ];

  // Also check extra custom scan dirs if provided (great for testing & user overrides)
  if (process.env.PROMPT_FORGE_EXTRA_CLI_DIRS) {
    for (const d of process.env.PROMPT_FORGE_EXTRA_CLI_DIRS.split(path.delimiter)) {
      if (d.trim()) baseDirs.unshift(d.trim());
    }
  }

  // Deduplicate case-insensitively
  const seen = new Set();
  const deduped = [];
  for (const dir of baseDirs) {
    if (!dir) continue;
    const norm = path.resolve(dir).toLowerCase();
    if (!seen.has(norm)) {
      seen.add(norm);
      deduped.push(dir);
    }
  }

  cachedWinExtraDirs = deduped;
  return deduped;
}

function getWindowsAppxInstallLocations() {
  if (process.platform !== 'win32') return [];
  if (cachedAppxPackages !== null) return cachedAppxPackages;

  try {
    const out = execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        "Get-AppxPackage | Where-Object { $_.InstallLocation } | ForEach-Object { $_.Name + '|' + $_.InstallLocation }"
      ],
      {
        encoding: 'utf8',
        timeout: 4000,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore']
      }
    );
    cachedAppxPackages = out
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const sep = line.indexOf('|');
        return sep > 0
          ? { name: line.slice(0, sep).trim(), location: line.slice(sep + 1).trim() }
          : null;
      })
      .filter(Boolean);
  } catch {
    cachedAppxPackages = [];
  }
  return cachedAppxPackages;
}

function searchWindowsAppInstallDirs(command, candidateNames) {
  const home = process.env.USERPROFILE || os.homedir();
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';

  const cmdLower = command.replace(/\.[a-z0-9]+$/i, '').toLowerCase();
  const hints = KNOWN_VENDOR_HINTS[cmdLower] || [cmdLower];
  const candidateLowerSet = new Set(candidateNames.map((n) => n.toLowerCase()));

  const matchesHint = (folderName) => {
    const lower = folderName.toLowerCase();
    return hints.some((h) => lower.includes(h));
  };

  // 1. Direct per-app folders in %LOCALAPPDATA%, %APPDATA%, %USERPROFILE%
  const directRoots = [
    path.join(localAppData, cmdLower),
    path.join(localAppData, cmdLower, 'bin'),
    path.join(appData, cmdLower),
    path.join(appData, cmdLower, 'bin'),
    path.join(home, `.${cmdLower}`),
    path.join(home, `.${cmdLower}`, 'bin')
  ];
  for (const dir of directRoots) {
    const hit = findInDirectory(dir, candidateNames);
    if (hit) return { path: hit, source: 'install-dir' };
  }

  // 2. Windows App install roots (%LOCALAPPDATA%\Programs, Program Files, WinGet Packages)
  const appRoots = [
    path.join(localAppData, 'Programs'),
    path.join(localAppData, 'Microsoft', 'WinGet', 'Packages'),
    programFiles,
    programFilesX86
  ];

  // Include custom roots for testing/overrides
  if (process.env.PROMPT_FORGE_WIN_APP_ROOTS) {
    for (const r of process.env.PROMPT_FORGE_WIN_APP_ROOTS.split(path.delimiter)) {
      if (r.trim()) appRoots.unshift(r.trim());
    }
  }

  for (const root of appRoots) {
    // Direct check in root
    const directHit = findInDirectory(root, candidateNames);
    if (directHit) return { path: directHit, source: 'install-dir' };

    for (const entry of safeReadDir(root)) {
      if (!entry.isDirectory()) continue;
      if (!matchesHint(entry.name)) continue;
      const appDir = path.join(root, entry.name);
      const hit = searchDirLimited(appDir, candidateLowerSet, 3);
      if (hit) return { path: hit, source: 'install-dir' };
    }
  }

  // 3. IDE extension bundled CLIs (VS Code / Cursor / Windsurf / Antigravity, e.g. openai.chatgpt-*/bin/windows-x86_64/codex.exe)
  const ideExtRoots = [
    path.join(home, '.vscode', 'extensions'),
    path.join(home, '.vscode-insiders', 'extensions'),
    path.join(home, '.cursor', 'extensions'),
    path.join(home, '.antigravity', 'extensions'),
    path.join(home, '.windsurf', 'extensions')
  ];

  for (const extRoot of ideExtRoots) {
    const matchedDirs = safeReadDir(extRoot)
      .filter((e) => e.isDirectory() && matchesHint(e.name))
      // Sort descending so newest extension version wins
      .sort((a, b) => b.name.localeCompare(a.name));

    for (const entry of matchedDirs) {
      const hit = searchDirLimited(path.join(extRoot, entry.name), candidateLowerSet, 3);
      if (hit) return { path: hit, source: 'ide-extension' };
    }
  }

  // 4. Windows Registry App Paths
  const regHit = queryWindowsAppPathsRegistry(command);
  if (regHit) return { path: regHit, source: 'registry' };

  // 5. Microsoft Store / MSIX AppX packages (e.g. OpenAI.Codex_* desktop app)
  const appxList = getWindowsAppxInstallLocations();
  for (const pkg of appxList) {
    if (!matchesHint(pkg.name)) continue;
    const hit = searchDirLimited(pkg.location, candidateLowerSet, 3);
    if (hit) return { path: hit, source: 'windows-appx' };
  }

  return null;
}

/**
 * Resolves a CLI command to a launchable file path.
 * Checks direct path -> process PATH -> Windows toolchain/install dirs -> IDE extensions -> Registry -> MSIX AppX.
 * Returns { path: string, source: string } or null.
 */
export function resolveExecutable(command, { bypassCache = false } = {}) {
  if (!command || typeof command !== 'string') return null;
  const trimmed = command.trim();
  if (!trimmed) return null;

  const cacheKey = `${trimmed}::${process.env.PROMPT_FORGE_EXTRA_CLI_DIRS || ''}::${process.env.PROMPT_FORGE_WIN_APP_ROOTS || ''}`;
  if (!bypassCache && detectionCache.has(cacheKey)) {
    return detectionCache.get(cacheKey);
  }

  let resolved = null;

  // 1. Direct path
  if (path.isAbsolute(trimmed) || trimmed.includes('/') || trimmed.includes('\\')) {
    if (isReadableFile(trimmed)) {
      resolved = { path: trimmed, source: 'direct' };
    }
    detectionCache.set(cacheKey, resolved);
    return resolved;
  }

  const candidateNames = getCandidateNames(trimmed);

  // 2. Current process PATH
  const pathEnv = process.env.PATH || process.env.Path || '';
  const pathDirs = pathEnv.split(path.delimiter).filter(Boolean);
  for (const dir of pathDirs) {
    const hit = findInDirectory(dir, candidateNames);
    if (hit) {
      resolved = { path: hit, source: 'path' };
      detectionCache.set(cacheKey, resolved);
      return resolved;
    }
  }

  // 3. Windows extra directories (package managers, user/system Registry PATH, App install dirs, IDE extensions, MSIX)
  if (process.platform === 'win32') {
    for (const dir of getWindowsExtraSearchDirs()) {
      const hit = findInDirectory(dir, candidateNames);
      if (hit) {
        resolved = { path: hit, source: 'install-dir' };
        detectionCache.set(cacheKey, resolved);
        return resolved;
      }
    }

    const appHit = searchWindowsAppInstallDirs(trimmed, candidateNames);
    if (appHit) {
      resolved = appHit;
      detectionCache.set(cacheKey, resolved);
      return resolved;
    }
  } else {
    // Common Unix non-PATH locations
    const home = os.homedir();
    const unixExtra = [
      path.join(home, '.local', 'bin'),
      path.join(home, '.cargo', 'bin'),
      path.join(home, '.bun', 'bin'),
      path.join(home, '.npm-global', 'bin'),
      '/opt/homebrew/bin',
      '/usr/local/bin'
    ];
    for (const dir of unixExtra) {
      const hit = findInDirectory(dir, candidateNames);
      if (hit) {
        resolved = { path: hit, source: 'install-dir' };
        detectionCache.set(cacheKey, resolved);
        return resolved;
      }
    }
  }

  detectionCache.set(cacheKey, null);
  return null;
}

export function findExecutableInPath(command) {
  const res = resolveExecutable(command);
  return res ? res.path : null;
}

const SOURCE_LABELS = {
  direct: '本机已检测到指定路径',
  path: '本机已检测到命令 (PATH)',
  'install-dir': '已在安装目录自动发现（无需配置 PATH）',
  'ide-extension': '已在 IDE 扩展目录自动发现（无需配置 PATH）',
  registry: '已通过 Windows 注册表自动发现',
  'windows-appx': '已在 Windows 应用目录自动发现（MSIX）'
};

export function detectProviderAvailability(provider) {
  if (!provider) {
    return { ready: false, statusText: '未配置', detectedPath: null, detectedSource: null };
  }

  if (provider.type === 'local-cli') {
    const resolved = resolveExecutable(provider.command);
    if (resolved) {
      return {
        ready: true,
        statusText: SOURCE_LABELS[resolved.source] || '本机已检测到命令',
        detectedPath: resolved.path,
        detectedSource: resolved.source
      };
    }
    return {
      ready: false,
      statusText: `未检测到 ${provider.command}（已扫描 PATH 与应用安装目录）`,
      detectedPath: null,
      detectedSource: null
    };
  }

  if (provider.requireApiKey === false) {
    return { ready: true, statusText: '本地免 Key 服务', detectedPath: null, detectedSource: null };
  }
  if (provider.apiKey) {
    return { ready: true, statusText: '已保存 API Key', detectedPath: null, detectedSource: null };
  }
  if (provider.apiKeyEnv && process.env[provider.apiKeyEnv]) {
    return {
      ready: true,
      statusText: `已读取环境变量 ${provider.apiKeyEnv}`,
      detectedPath: null,
      detectedSource: null
    };
  }
  return { ready: false, statusText: '待填写 API Key', detectedPath: null, detectedSource: null };
}
