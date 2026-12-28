export async function callOpenAICompat(provider, request) {
  const apiKey = provider.apiKey || (provider.apiKeyEnv ? process.env[provider.apiKeyEnv] : '');
  const requireKey = provider.requireApiKey !== false;

  if (requireKey && !apiKey) {
    const envHint = provider.apiKeyEnv ? ` 或设置环境变量 ${provider.apiKeyEnv}` : '';
    throw new Error(`未配置 ${provider.name} 的 API Key，请在「AI 接入设置」中填写${envHint}`);
  }

  const messages = [];
  if (request.system) {
    messages.push({ role: 'system', content: request.system });
  }
  if (Array.isArray(request.messages) && request.messages.length > 0) {
    for (const msg of request.messages) {
      messages.push({ role: msg.role, content: msg.content });
    }
  } else if (request.prompt) {
    messages.push({ role: 'user', content: request.prompt });
  }

  const baseUrl = String(provider.baseUrl || '').replace(/\/+$/, '');
  const url = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const headers = {
    'Content-Type': 'application/json',
    ...(provider.headers || {})
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const makeBody = (withJsonFormat) => {
    const body = {
      model: request.model || provider.model,
      messages,
      temperature: request.temperature ?? 0.6
    };
    if (Number.isInteger(request.maxTokens) && request.maxTokens > 0) {
      body.max_tokens = request.maxTokens;
    }
    if (withJsonFormat && request.expectJson) {
      body.response_format = { type: 'json_object' };
    }
    return body;
  };

  const timeoutMs = request.timeoutMs || provider.timeoutMs || 90000;

  async function doFetch(withJsonFormat) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(makeBody(withJsonFormat)),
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

  let response = await doFetch(Boolean(request.expectJson));

  // Some OpenAI-compatible gateways reject response_format: json_object
  if (!response.ok && request.expectJson && response.status === 400 && /response_format/i.test(response.text)) {
    response = await doFetch(false);
  }

  if (!response.ok) {
    let detail = response.text;
    try {
      const parsed = JSON.parse(response.text);
      detail = parsed?.error?.message || parsed?.message || response.text;
    } catch {
      // keep raw text
    }
    throw new Error(`${provider.name} 接口报错 (HTTP ${response.status}): ${detail}`);
  }

  let data;
  try {
    data = JSON.parse(response.text);
  } catch {
    throw new Error(`${provider.name} 返回了非 JSON 响应: ${response.text.slice(0, 300)}`);
  }

  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error(`${provider.name} 返回内容为空`);
  }

  return {
    content: content.trim(),
    model: data.model || request.model || provider.model
  };
}
