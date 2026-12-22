import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ENC_PREFIX = 'enc:v1:';

const derivedKeyCache = new Map();

function getMachineSalt() {
  let username = 'user';
  try {
    username = os.userInfo().username || 'user';
  } catch {
    // ignore
  }
  return `prompt-forge|${os.hostname()}|${username}`;
}

function getKeyFilePath(dataDir) {
  return path.join(dataDir, '.secret.key');
}

function getOrCreateMasterKey(dataDir) {
  const customSecret = process.env.PROMPT_FORGE_MASTER_KEY || '';
  const cacheKey = `${dataDir}::${customSecret ? 'env' : 'file'}`;
  if (derivedKeyCache.has(cacheKey)) {
    return derivedKeyCache.get(cacheKey);
  }

  let baseMaterial;
  if (customSecret) {
    baseMaterial = Buffer.from(customSecret, 'utf8');
  } else {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const keyFile = getKeyFilePath(dataDir);
    if (fs.existsSync(keyFile)) {
      const hex = fs.readFileSync(keyFile, 'utf8').trim();
      baseMaterial = Buffer.from(hex, 'hex');
    } else {
      baseMaterial = crypto.randomBytes(32);
      fs.writeFileSync(keyFile, baseMaterial.toString('hex'), { encoding: 'utf8', mode: 0o600 });
    }
  }

  const derived = Buffer.from(
    crypto.hkdfSync(
      'sha256',
      baseMaterial,
      Buffer.from(getMachineSalt(), 'utf8'),
      Buffer.from('prompt-forge-api-key-aes256gcm-v1', 'utf8'),
      32
    )
  );

  derivedKeyCache.set(cacheKey, derived);
  return derived;
}

export function isEncryptedValue(value) {
  return typeof value === 'string' && value.startsWith(ENC_PREFIX);
}

export function encryptApiKey(plainText, dataDir) {
  if (!plainText || typeof plainText !== 'string') return '';
  const trimmed = plainText.trim();
  if (!trimmed) return '';
  if (isEncryptedValue(trimmed)) return trimmed;

  const key = getOrCreateMasterKey(dataDir);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${ENC_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptApiKey(storedValue, dataDir) {
  if (!storedValue || typeof storedValue !== 'string') return '';
  if (!isEncryptedValue(storedValue)) {
    return storedValue;
  }

  const payload = storedValue.slice(ENC_PREFIX.length);
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('已加密的 API Key 格式损坏');
  }

  const [ivB64, tagB64, dataB64] = parts;
  const key = getOrCreateMasterKey(dataDir);
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const ciphertext = Buffer.from(dataB64, 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function clearCryptoCache() {
  derivedKeyCache.clear();
}
