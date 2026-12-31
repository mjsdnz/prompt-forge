import { getProvider } from '../config/store.js';
import { buildUnifiedSystemPrompt, loadUnifiedSkill } from '../config/skill.js';
import { callOpenAICompat } from './adapters/openaiCompat.js';
import { callGeminiApi } from './adapters/geminiApi.js';
import { callLocalCli } from './adapters/localCli.js';

/**
 * Strips `<think>...</think>` or `<thought>...</thought>` reasoning blocks
 * emitted by reasoning models (DeepSeek-R1, QwQ, local Ollama reasoning models)
 * so all models return clean, uniform final output.
 */
export function normalizeModelOutput(text) {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
    .trim();
}

export async function runProviderCall(request = {}) {
  const startedAt = Date.now();
  const provider = request.providerOverride || getProvider(request.providerId);

  if (!provider) {
    return {
      ok: false,
      error: `未找到可用的 AI 接入配置${request.providerId ? ` (${request.providerId})` : ''}`,
      durationMs: Date.now() - startedAt
    };
  }

  try {
    // Apply Unified Skill when skillMode or useUnifiedSkill is requested
    const effectiveRequest = { ...request };
    let skillMeta = null;

    if (request.skillMode || request.useUnifiedSkill) {
      const mode = typeof request.skillMode === 'string' ? request.skillMode : 'global';
      const skill = loadUnifiedSkill();
      effectiveRequest.system = buildUnifiedSystemPrompt(mode, request.system || '');
      skillMeta = { name: skill.name, version: skill.version, mode };
    }

    let result;
    if (provider.type === 'openai-compat') {
      result = await callOpenAICompat(provider, effectiveRequest);
    } else if (provider.type === 'gemini-api') {
      result = await callGeminiApi(provider, effectiveRequest);
    } else if (provider.type === 'local-cli') {
      result = await callLocalCli(provider, effectiveRequest);
    } else {
      throw new Error(`未知的 AI 接入类型: ${provider.type}`);
    }

    const cleanedContent = normalizeModelOutput(result.content);
    if (!cleanedContent) {
      throw new Error(`${provider.name} 过滤思维标签后返回内容为空`);
    }

    return {
      ok: true,
      providerId: provider.id,
      providerName: provider.name,
      type: provider.type,
      model: result.model || provider.model || '',
      content: cleanedContent,
      ...(skillMeta ? { skill: skillMeta } : {}),
      durationMs: Date.now() - startedAt
    };
  } catch (err) {
    return {
      ok: false,
      providerId: provider.id,
      providerName: provider.name,
      type: provider.type,
      model: provider.model || '',
      error: err.message || String(err),
      durationMs: Date.now() - startedAt
    };
  }
}
