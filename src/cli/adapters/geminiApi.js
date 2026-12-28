export async function callGeminiApi(provider, request) {
  const apiKey = provider.apiKey || (provider.apiKeyEnv ? process.env[provider.apiKeyEnv] : '');
  if (!apiKey) {
    const envHint = provider.apiKeyEnv ? ` 或设置环境变量 ${provider.apiKeyEnv}` : '';
    throw new Error(`未配置 ${provider.name} 的 API Key，请在「AI 接入设置」中填写${envHint}`);
  }

  const model = request.model || provider.model || 'gemini-2.5-flash';
  const baseUrl = String(provider.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
  const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const contents = [];
  if (Array.isArray(request.messages) && request.messages.length > 0) {
    for (const msg of request.messages) {
      contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }]
      });
    }
  } else if (request.prompt) {
    contents.push({
      role: 'user',
      parts: [{ text: request.prompt }]
    });
  }

  const makeBody = (withThinkingConfig) => {
    const body = {
      contents,
      generationConfig: {
        temperature: request.temperature ?? 0.6
      }
    };

    if (Number.isInteger(request.maxTokens) && request.maxTokens > 0) {
      body.generationConfig.maxOutputTokens = request.maxTokens;
    }

    if (withThinkingConfig && request.fast) {
      body.generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }

    if (request.system) {
      body.systemInstruction = {
        parts: [{ text: request.system }]
      };
    }

    if (request.expectJson) {
      body.generationConfig.responseMimeType = 'application/json';
    }
    return body;
  };

  const timeoutMs = request.timeoutMs || provider.timeoutMs || 90000;

  async function doFetch(withThinkingConfig) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(provider.headers || {})
        },
        body: JSON.stringify(makeBody(withThinkingConfig)),
        signal: controller.signal
      });
      const text = await res.text();
      return { ok: res.ok, status: res.status, text };
    } catch (err) {
      if (err.name === 'AbortError') {
        throw new Error(`请求 ${provider.name} 超时（>${timeoutMs}ms）`);
      }
      throw new Error(`连接 ${provider.name} 失败: ${err.message}`);
    } finally {
      clearTimeout(timer);
    }
  }

  let response = await doFetch(Boolean(request.fast));
  if (!response.ok && request.fast && response.status === 400 && /thinking/i.test(response.text)) {
    response = await doFetch(false);
  }

  const res = response;
  const text = response.text;

  if (!res.ok) {
    let detail = text;
    try {
      const parsed = JSON.parse(text);
      detail = parsed?.error?.message || text;
    } catch {
      // keep raw
    }
    throw new Error(`${provider.name} 接口报错 (HTTP ${res.status}): ${detail}`);
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`${provider.name} 返回了非 JSON 响应: ${text.slice(0, 300)}`);
  }

  const parts = data?.candidates?.[0]?.content?.parts || [];
  const content = parts.map((p) => p.text || '').join('').trim();
  if (!content) {
    throw new Error(`${provider.name} 返回内容为空`);
  }

  return {
    content,
    model
  };
}
