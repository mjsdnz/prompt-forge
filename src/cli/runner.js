import { getProvider } from '../config/store.js';
import { callOpenAICompat } from './adapters/openaiCompat.js';
import { callGeminiApi } from './adapters/geminiApi.js';
import { callLocalCli } from './adapters/localCli.js';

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
    let result;
    if (provider.type === 'openai-compat') {
      result = await callOpenAICompat(provider, request);
    } else if (provider.type === 'gemini-api') {
      result = await callGeminiApi(provider, request);
    } else if (provider.type === 'local-cli') {
      result = await callLocalCli(provider, request);
    } else {
      throw new Error(`未知的 AI 接入类型: ${provider.type}`);
    }

    return {
      ok: true,
      providerId: provider.id,
      providerName: provider.name,
      type: provider.type,
      model: result.model || provider.model || '',
      content: result.content,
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
