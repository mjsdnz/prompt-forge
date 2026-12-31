import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const DEFAULT_SKILL_PATH = path.join(ROOT_DIR, 'skills', 'prompt-forge-unified', 'SKILL.md');

let cachedSkill = null;

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) {
    return { meta: {}, body: raw };
  }
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx > 0) {
      const key = line.slice(0, idx).trim();
      const val = line.slice(idx + 1).trim();
      meta[key] = val;
    }
  }
  return { meta, body: raw.slice(match[0].length) };
}

function parseSections(body) {
  const sections = {};
  const markerRe = /<!--\s*section:([a-z0-9_-]+)\s*-->/gi;
  const matches = [...body.matchAll(markerRe)];

  if (matches.length === 0) {
    sections.global = body.trim();
    return sections;
  }

  for (let i = 0; i < matches.length; i++) {
    const name = matches[i][1].toLowerCase();
    const start = matches[i].index + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : body.length;
    sections[name] = body.slice(start, end).trim();
  }
  return sections;
}

export function getSkillFilePath() {
  return process.env.PROMPT_FORGE_SKILL_PATH
    ? path.resolve(process.env.PROMPT_FORGE_SKILL_PATH)
    : DEFAULT_SKILL_PATH;
}

export function clearSkillCache() {
  cachedSkill = null;
}

export function loadUnifiedSkill({ reload = false } = {}) {
  const filePath = getSkillFilePath();
  if (!reload && cachedSkill && cachedSkill.filePath === filePath) {
    return cachedSkill;
  }

  if (!fs.existsSync(filePath)) {
    throw new Error(`未找到统一 Skill 文件: ${filePath}`);
  }

  const raw = fs.readFileSync(filePath, 'utf8');
  const { meta, body } = parseFrontmatter(raw);
  const sections = parseSections(body);

  cachedSkill = {
    filePath,
    name: meta.name || 'prompt-forge-unified',
    version: meta.version || '1.0.0',
    description: meta.description || '',
    sections,
    raw
  };
  return cachedSkill;
}

/**
 * Builds the standardized system instruction for a given mode by combining
 * the `global` rules + the mode-specific section from `SKILL.md`.
 */
export function buildUnifiedSystemPrompt(mode = 'global', extraContext = '') {
  const skill = loadUnifiedSkill();
  const parts = [];

  if (skill.sections.global) {
    parts.push(skill.sections.global);
  }
  if (mode && mode !== 'global' && skill.sections[mode]) {
    parts.push(skill.sections[mode]);
  }
  if (extraContext && String(extraContext).trim()) {
    parts.push(String(extraContext).trim());
  }

  return parts.join('\n\n');
}

export function getSkillSummary() {
  const skill = loadUnifiedSkill();
  return {
    name: skill.name,
    version: skill.version,
    description: skill.description,
    filePath: skill.filePath,
    modes: Object.keys(skill.sections)
  };
}
