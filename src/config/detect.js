import fs from 'node:fs';
import path from 'node:path';

/**
 * Fast, cross-platform PATH lookup without spawning external processes.
 * Returns the resolved executable path if found, otherwise null.
 */
export function findExecutableInPath(command) {
  if (!command || typeof command !== 'string') return null;
  const trimmed = command.trim();
  if (!trimmed) return null;

  // Direct path check
  if (path.isAbsolute(trimmed) || trimmed.includes('/') || trimmed.includes('\\')) {
    return fs.existsSync(trimmed) ? trimmed : null;
  }

  const pathEnv = process.env.PATH || process.env.Path || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  const isWin = process.platform === 'win32';
  const exts = isWin
    ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
    : [''];

  const hasExt = isWin && /\.[a-z0-9]+$/i.test(trimmed);

  for (const dir of dirs) {
    const candidates = hasExt
      ? [path.join(dir, trimmed)]
      : exts.map((ext) => path.join(dir, `${trimmed}${ext.toLowerCase()}`)).concat(
          isWin ? exts.map((ext) => path.join(dir, `${trimmed}${ext.toUpperCase()}`)) : []
        );

    for (const fullPath of candidates) {
      try {
        if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
          return fullPath;
        }
      } catch {
        // ignore permission errors on individual PATH entries
      }
    }
  }

  return null;
}

export function detectProviderAvailability(provider) {
  if (!provider) {
    return { ready: false, statusText: '未配置', detectedPath: null };
  }

  if (provider.type === 'local-cli') {
    const foundPath = findExecutableInPath(provider.command);
    if (foundPath) {
      return {
        ready: true,
        statusText: '本机已检测到命令',
        detectedPath: foundPath
      };
    }
    return {
      ready: false,
      statusText: `未在 PATH 中检测到 ${provider.command}`,
      detectedPath: null
    };
  }

  if (provider.requireApiKey === false) {
    return { ready: true, statusText: '本地免 Key 服务', detectedPath: null };
  }
  if (provider.apiKey) {
    return { ready: true, statusText: '已保存 API Key', detectedPath: null };
  }
  if (provider.apiKeyEnv && process.env[provider.apiKeyEnv]) {
    return {
      ready: true,
      statusText: `已读取环境变量 ${provider.apiKeyEnv}`,
      detectedPath: null
    };
  }
  return { ready: false, statusText: '待填写 API Key', detectedPath: null };
}
