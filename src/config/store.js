import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRESET_PROVIDERS } from './presets.js';
import { detectProviderAvailability } from './detect.js';
import { encryptApiKey, decryptApiKey, isEncryptedValue } from './crypto.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

let cachedVersion = null;
export function getAppVersion() {
  if (cachedVersion) return cachedVersion;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
    cachedVersion = pkg.version || '1.0.0';
  } catch {
    cachedVersion = '1.0.0';
  }
  return cachedVersion;
}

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
  const dataDir = ensureDataDir();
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

  // Transparently decrypt API keys in memory and auto-migrate any legacy plaintext keys on disk
  let migratedPlaintext = false;
  for (const p of providers) {
    if (p && typeof p.apiKey === 'string' && p.apiKey.trim() !== '') {
      if (isEncryptedValue(p.apiKey)) {
        try {
          p.apiKey = decryptApiKey(p.apiKey, dataDir);
          p._encryptedOnDisk = true;
        } catch {
          p.apiKey = '';
          p._decryptError = true;
        }
      } else {
        // Legacy plaintext key found -> will be encrypted on disk immediately
        migratedPlaintext = true;
        p._encryptedOnDisk = true;
      }
    }
  }

  const config = {
    activeProviderId: parsed.activeProviderId || providers[0]?.id || 'deepseek',
    providers
  };

  if (changed || migratedPlaintext) {
    saveConfig(config);
  }
  return config;
}

export function saveConfig(config) {
  const dataDir = ensureDataDir();
  const filePath = getProvidersPath();
  const toPersist = {
    activeProviderId: config.activeProviderId,
    providers: (config.providers || []).map((p) => {
      const copy = clone(p);
      delete copy._encryptedOnDisk;
      delete copy._decryptError;
      if (typeof copy.apiKey === 'string' && copy.apiKey.trim() !== '') {
        copy.apiKey = encryptApiKey(copy.apiKey, dataDir);
      }
      return copy;
    })
  };
  fs.writeFileSync(filePath, JSON.stringify(toPersist, null, 2), 'utf8');
}

export function getSecurityStatus() {
  const filePath = getProvidersPath();
  let encryptedKeyCount = 0;
  let plaintextKeyCount = 0;
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      for (const p of parsed.providers || []) {
        if (typeof p.apiKey === 'string' && p.apiKey.trim() !== '') {
          if (isEncryptedValue(p.apiKey)) encryptedKeyCount++;
          else plaintextKeyCount++;
        }
      }
    } catch {
      // ignore
    }
  }
  return {
    algorithm: 'AES-256-GCM',
    keyDerivation: 'HKDF-SHA256 (Machine+User Bound)',
    keySource: process.env.PROMPT_FORGE_MASTER_KEY ? 'env:PROMPT_FORGE_MASTER_KEY' : 'data/.secret.key',
    encryptedKeyCount,
    plaintextKeyCount
  };
}

export function maskApiKey(key) {
  if (!key || typeof key !== 'string') return '';
  if (key.length <= 8) return '••••••••';
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

export function sanitizeProviderForClient(provider) {
  const envKey = provider.apiKeyEnv ? process.env[provider.apiKeyEnv] : '';
  const availability = detectProviderAvailability(provider);
  const clean = { ...provider };
  const decryptError = Boolean(clean._decryptError);
  delete clean._encryptedOnDisk;
  delete clean._decryptError;
  return {
    ...clean,
    apiKey: '',
    apiKeyMasked: maskApiKey(provider.apiKey),
    hasApiKey: Boolean(provider.apiKey),
    hasEnvKey: Boolean(envKey),
    encryptedAtRest: Boolean(provider.apiKey),
    decryptError,
    ready: availability.ready,
    statusText: decryptError ? '密钥无法在当前设备解密，请重新输入' : availability.statusText,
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

function normalizeHistoryItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const createdAt = raw.createdAt || new Date().toISOString();
  return {
    id: raw.id || `hist-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    project: String(raw.project || '默认项目').trim() || '默认项目',
    title: String(raw.title || '未命名提示词').trim() || '未命名提示词',
    tags: Array.isArray(raw.tags) ? raw.tags.map((t) => String(t).trim()).filter(Boolean) : [],
    requirement: String(raw.requirement || ''),
    category: String(raw.category || 'general'),
    understanding: String(raw.understanding || ''),
    answers: Array.isArray(raw.answers) ? raw.answers : [],
    prompt: String(raw.prompt || ''),
    summary: String(raw.summary || ''),
    highlights: Array.isArray(raw.highlights) ? raw.highlights : [],
    usageTips: Array.isArray(raw.usageTips) ? raw.usageTips : [],
    style: String(raw.style || 'structured'),
    targetLanguage: String(raw.targetLanguage || 'zh'),
    providerName: String(raw.providerName || ''),
    pinned: Boolean(raw.pinned),
    revisions: Array.isArray(raw.revisions) ? raw.revisions : [],
    createdAt,
    updatedAt: raw.updatedAt || createdAt
  };
}

function saveHistoryList(items) {
  const sorted = [...items].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt));
  });
  const trimmed = sorted.slice(0, 200);
  fs.writeFileSync(getHistoryPath(), JSON.stringify(trimmed, null, 2), 'utf8');
  return trimmed;
}

export function listHistory() {
  const filePath = getHistoryPath();
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeHistoryItem)
      .filter(Boolean)
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt));
      });
  } catch {
    return [];
  }
}

export function listProjects() {
  const items = listHistory();
  const counts = new Map();
  counts.set('默认项目', 0);
  for (const item of items) {
    const name = item.project || '默认项目';
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
}

export function addHistory(entry) {
  const history = listHistory();
  const now = new Date().toISOString();
  const item = normalizeHistoryItem({
    ...entry,
    id: `hist-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: now,
    updatedAt: now,
    revisions: [
      {
        version: 1,
        prompt: String(entry?.prompt || ''),
        note: entry?.note || '初始生成',
        savedAt: now
      }
    ]
  });
  history.unshift(item);
  saveHistoryList(history);
  return item;
}

export function updateHistory(id, patch = {}) {
  const history = listHistory();
  const idx = history.findIndex((item) => item.id === id);
  if (idx < 0) {
    throw new Error(`未找到指定的提示词记录: ${id}`);
  }

  const current = history[idx];
  const now = new Date().toISOString();
  const nextPrompt = patch.prompt !== undefined ? String(patch.prompt) : current.prompt;
  const revisions = Array.isArray(current.revisions) ? [...current.revisions] : [];

  // Ensure initial revision exists for legacy items
  if (revisions.length === 0 && current.prompt) {
    revisions.push({
      version: 1,
      prompt: current.prompt,
      note: '初始版本',
      savedAt: current.createdAt || now
    });
  }

  // Record a new revision whenever prompt text actually changed
  if (patch.prompt !== undefined && nextPrompt.trim() && nextPrompt !== current.prompt) {
    revisions.push({
      version: revisions.length + 1,
      prompt: nextPrompt,
      note: String(patch.note || '手动编辑 / 微调保存').trim(),
      savedAt: now
    });
  }

  const updated = normalizeHistoryItem({
    ...current,
    ...(patch.title !== undefined ? { title: String(patch.title).trim() || current.title } : {}),
    ...(patch.project !== undefined ? { project: String(patch.project).trim() || '默认项目' } : {}),
    ...(patch.tags !== undefined ? { tags: Array.isArray(patch.tags) ? patch.tags : current.tags } : {}),
    ...(patch.pinned !== undefined ? { pinned: Boolean(patch.pinned) } : {}),
    ...(patch.style !== undefined ? { style: String(patch.style) } : {}),
    ...(patch.targetLanguage !== undefined ? { targetLanguage: String(patch.targetLanguage) } : {}),
    ...(patch.summary !== undefined ? { summary: String(patch.summary) } : {}),
    prompt: nextPrompt,
    revisions: revisions.slice(-20),
    updatedAt: now
  });

  history[idx] = updated;
  const savedList = saveHistoryList(history);
  return { item: updated, items: savedList };
}

export function deleteHistory(id) {
  const history = listHistory().filter((item) => item.id !== id);
  return saveHistoryList(history);
}
