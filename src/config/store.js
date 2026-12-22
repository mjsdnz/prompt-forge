import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRESET_PROVIDERS } from './presets.js';
import { detectProviderAvailability } from './detect.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

function getDataDir() {
  return process.env.PROMPT_FORGE_DATA_DIR
    ? path.resolve(process.env.PROMPT_FORGE_DATA_DIR)
    : path.join(ROOT_DIR, 'data');
}

function ensureDataDir() {
  const dir = getDataDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function getProvidersPath() {
  return path.join(ensureDataDir(), 'providers.json');
}

function getHistoryPath() {
  return path.join(ensureDataDir(), 'history.json');
}

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function loadConfig() {
  const filePath = getProvidersPath();
  if (!fs.existsSync(filePath)) {
    const initial = {
      activeProviderId: PRESET_PROVIDERS[0].id,
      providers: clone(PRESET_PROVIDERS)
    };
    saveConfig(initial);
    return initial;
  }

  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw);
  const providers = Array.isArray(parsed.providers) ? parsed.providers : [];
  const existingIds = new Set(providers.map((p) => p.id));

  let changed = false;
  for (const preset of PRESET_PROVIDERS) {
    if (!existingIds.has(preset.id)) {
      providers.push(clone(preset));
      changed = true;
    }
  }

  const config = {
    activeProviderId: parsed.activeProviderId || providers[0]?.id || 'deepseek',
    providers
  };

  if (changed) {
    saveConfig(config);
  }
  return config;
}

export function saveConfig(config) {
  const filePath = getProvidersPath();
  fs.writeFileSync(filePath, JSON.stringify(config, null, 2), 'utf8');
}

export function maskApiKey(key) {
  if (!key || typeof key !== 'string') return '';
  if (key.length <= 8) return '••••••••';
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

export function sanitizeProviderForClient(provider) {
  const envKey = provider.apiKeyEnv ? process.env[provider.apiKeyEnv] : '';
  const availability = detectProviderAvailability(provider);
  return {
    ...provider,
    apiKey: '',
    apiKeyMasked: maskApiKey(provider.apiKey),
    hasApiKey: Boolean(provider.apiKey),
    hasEnvKey: Boolean(envKey),
    ready: availability.ready,
    statusText: availability.statusText,
    detectedPath: availability.detectedPath,
    detectedSource: availability.detectedSource
  };
}

export function getProviders({ sanitize = false } = {}) {
  const config = loadConfig();
  return {
    activeProviderId: config.activeProviderId,
    providers: sanitize
      ? config.providers.map(sanitizeProviderForClient)
      : config.providers
  };
}

export function getProvider(id) {
  const config = loadConfig();
  const targetId = id || config.activeProviderId;
  return config.providers.find((p) => p.id === targetId) || null;
}

export function setActiveProviderId(id) {
  const config = loadConfig();
  const found = config.providers.find((p) => p.id === id);
  if (!found) {
    throw new Error(`未找到指定的 AI 配置: ${id}`);
  }
  config.activeProviderId = id;
  saveConfig(config);
  return config;
}

export function upsertProvider(input) {
  if (!input || !input.name || !input.type) {
    throw new Error('配置必须包含 name 和 type');
  }
  const allowedTypes = ['openai-compat', 'gemini-api', 'local-cli'];
  if (!allowedTypes.includes(input.type)) {
    throw new Error(`不支持的接入类型: ${input.type}`);
  }

  const config = loadConfig();
  const id =
    (input.id && String(input.id).trim()) ||
    `custom-${Date.now().toString(36)}`;

  const existingIndex = config.providers.findIndex((p) => p.id === id);
  const existing = existingIndex >= 0 ? config.providers[existingIndex] : null;

  const isLocal = input.type === 'local-cli';
  const nextApiKey =
    input.clearApiKey === true
      ? ''
      : input.apiKey && String(input.apiKey).trim() !== ''
        ? String(input.apiKey).trim()
        : existing?.apiKey || '';

  const provider = {
    id,
    name: String(input.name).trim(),
    category: isLocal ? 'local-cli' : 'api',
    type: input.type,
    isPreset: existing ? Boolean(existing.isPreset) : false,
    description: String(input.description ?? existing?.description ?? '').trim(),
    model: String(input.model ?? existing?.model ?? '').trim(),
    timeoutMs: Number(input.timeoutMs) || existing?.timeoutMs || 90000
  };

  if (isLocal) {
    provider.command = String(input.command ?? existing?.command ?? '').trim();
    if (!provider.command) {
      throw new Error('本地 CLI 接入方式必须填写 command（可执行命令名或路径）');
    }
    provider.args = Array.isArray(input.args)
      ? input.args.map((a) => String(a))
      : existing?.args || [];
    provider.inputMode = input.inputMode === 'args' ? 'args' : 'stdin';
  } else {
    provider.baseUrl = String(input.baseUrl ?? existing?.baseUrl ?? '').trim().replace(/\/+$/, '');
    if (!provider.baseUrl) {
      throw new Error('API 接入方式必须填写 baseUrl');
    }
    provider.apiKey = nextApiKey;
    provider.apiKeyEnv = String(input.apiKeyEnv ?? existing?.apiKeyEnv ?? '').trim();
    provider.requireApiKey = input.requireApiKey !== undefined ? Boolean(input.requireApiKey) : (existing?.requireApiKey ?? true);
    provider.headers =
      input.headers && typeof input.headers === 'object' && !Array.isArray(input.headers)
        ? input.headers
        : existing?.headers || {};
  }

  if (existingIndex >= 0) {
    config.providers[existingIndex] = provider;
  } else {
    config.providers.push(provider);
  }

  if (input.setActive) {
    config.activeProviderId = provider.id;
  }

  saveConfig(config);
  return provider;
}

export function deleteProvider(id) {
  const config = loadConfig();
  const idx = config.providers.findIndex((p) => p.id === id);
  if (idx < 0) {
    throw new Error(`未找到配置: ${id}`);
  }
  if (config.providers[idx].isPreset) {
    throw new Error('内置预设不可删除，但你可以修改它的参数或重置默认');
  }
  config.providers.splice(idx, 1);
  if (config.activeProviderId === id) {
    config.activeProviderId = config.providers[0]?.id || '';
  }
  saveConfig(config);
  return config;
}

export function resetPreset(id) {
  const preset = PRESET_PROVIDERS.find((p) => p.id === id);
  if (!preset) {
    throw new Error(`未找到内置预设: ${id}`);
  }
  const config = loadConfig();
  const idx = config.providers.findIndex((p) => p.id === id);
  if (idx >= 0) {
    config.providers[idx] = clone(preset);
  } else {
    config.providers.push(clone(preset));
  }
  saveConfig(config);
  return preset;
}

export function listHistory() {
  const filePath = getHistoryPath();
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addHistory(entry) {
  const history = listHistory();
  const item = {
    id: `hist-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    ...entry
  };
  history.unshift(item);
  const trimmed = history.slice(0, 50);
  fs.writeFileSync(getHistoryPath(), JSON.stringify(trimmed, null, 2), 'utf8');
  return item;
}

export function deleteHistory(id) {
  const history = listHistory().filter((item) => item.id !== id);
  fs.writeFileSync(getHistoryPath(), JSON.stringify(history, null, 2), 'utf8');
  return history;
}
