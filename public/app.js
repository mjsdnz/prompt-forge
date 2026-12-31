const DEPTH_META = {
  low: { label: '低', hint: '约 2–3 步 · 快速定调核心方向' },
  medium: { label: '中', hint: '约 4–5 步 · 均衡覆盖方向与约束' },
  high: { label: '高', hint: '约 6–7 步 · 深入边界、反面约束与质量标准' },
  exhaustive: { label: '事无巨细', hint: '约 8–10 步 · 全维度穷举细节，力求零歧义' }
};

const OPTION_TONE_META = {
  simple: { label: '简单', hint: '通俗大白话、零术语（仅影响专业度，不增减字数）' },
  normal: { label: '普通', hint: '清晰平衡，通俗与概念兼顾（仅影响专业度，不增减字数）' },
  professional: { label: '专业', hint: '行业标准术语与精准概念（仅影响专业度，不增减字数）' }
};

const state = {
  providers: [],
  activeProviderId: '',
  editingProviderId: null,
  stage: 'start', // 'start' | 'guide' | 'conflict' | 'result'
  category: 'auto',
  depth: 'medium',
  optionTone: 'normal',
  requirement: '',
  understanding: '',
  roadmap: [],
  stepHistory: [],
  answers: [],
  currentStepIndex: 0,
  currentSelected: new Set(),
  conflictDiagnosis: null,
  conflictSelections: {},
  conflictResolutions: [],
  explainContext: null, // { cacheKey, dimension, question, option, siblingOptions, onSelect }
  explainCache: {}, // cacheKey -> [{ role, content, metaText? }]
  explainBusy: false,
  result: null,
  style: 'structured',
  targetLanguage: 'zh',
  compareOpen: false,
  currentHistoryId: null,
  currentProject: '默认项目',
  currentRevisions: [],
  lastChangeNote: '',
  dirty: false,
  allHistoryItems: [],
  allProjects: [],
  selectedProjectFilter: '__all__',
  projectSearchQuery: ''
};

const $ = (id) => document.getElementById(id);

let toastTimer = null;
function showToast(msg, isError = false) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.toggle('error', isError);
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}

let loadingInterval = null;
function setLoading(visible, text = '正在通过统一 CLI 调用 AI...') {
  $('loadingText').textContent = text;
  $('loadingOverlay').classList.toggle('hidden', !visible);
  clearInterval(loadingInterval);
  if (visible) {
    const started = Date.now();
    $('loadingTimer').textContent = '已用时 0.0s';
    loadingInterval = setInterval(() => {
      const sec = ((Date.now() - started) / 1000).toFixed(1);
      $('loadingTimer').textContent = `已用时 ${sec}s`;
    }, 100);
  }
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => ({ ok: false, error: '服务器返回异常' }));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data;
}

function setStage(stage) {
  state.stage = stage;
  $('stageStart').classList.toggle('hidden', stage !== 'start');
  $('stageGuide').classList.toggle('hidden', stage !== 'guide');
  $('stageConflict').classList.toggle('hidden', stage !== 'conflict');
  $('stageResult').classList.toggle('hidden', stage !== 'result');
}

// ==================== Theme ====================

function initTheme() {
  const saved = localStorage.getItem('pf-theme') || 'light';
  applyTheme(saved);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('pf-theme', theme);
  $('themeToggleBtn').textContent = theme === 'dark' ? '☀' : '☾';
  $('themeToggleBtn').title = theme === 'dark' ? '切换到浅色主题' : '切换到深色主题';
}

// ==================== Providers & Smart Onboarding ====================

function isProviderReady(p) {
  if (!p) return false;
  if (typeof p.ready === 'boolean') return p.ready;
  if (p.type === 'local-cli') return Boolean(p.command);
  return Boolean(p.hasApiKey || p.hasEnvKey || p.requireApiKey === false);
}

async function loadProviders(refresh = false) {
  const data = await api(refresh ? '/api/providers/detect?refresh=1' : '/api/providers/detect');
  state.providers = data.providers || [];
  state.activeProviderId = data.activeProviderId || '';
  if (data.version && $('appVersionTag')) {
    $('appVersionTag').textContent = `v${data.version}`;
  }
  renderActiveProviderPill();
  renderOnboardingBanner();
  if (!$('providerModal').classList.contains('hidden')) {
    renderDetectedBar();
    renderProviderList();
    if (state.editingProviderId) {
      selectProviderForEdit(state.editingProviderId);
    }
  }
}

function renderActiveProviderPill() {
  const active = state.providers.find((p) => p.id === state.activeProviderId);
  if (!active) {
    $('activeProviderLabel').textContent = '未选择 AI 接入';
    $('activeProviderType').textContent = '设置';
    $('activeProviderDot').classList.remove('ready');
    return;
  }
  $('activeProviderLabel').textContent = active.name;
  $('activeProviderType').textContent = active.type === 'local-cli' ? 'CLI' : 'API';
  $('activeProviderDot').classList.toggle('ready', isProviderReady(active));
}

function renderOnboardingBanner() {
  const banner = $('onboardingBanner');
  const active = state.providers.find((p) => p.id === state.activeProviderId);
  if (isProviderReady(active)) {
    banner.classList.add('hidden');
    return;
  }

  const readyList = state.providers.filter((p) => isProviderReady(p));
  const actionsEl = $('onboardingActions');
  actionsEl.innerHTML = '';

  if (readyList.length > 0) {
    banner.classList.add('has-detected');
    const cliFirst = readyList.filter((p) => p.type === 'local-cli');
    const topPick = cliFirst[0] || readyList[0];
    $('onboardingTitle').textContent = `已自动检测到 ${readyList.length} 个立即可用的 AI 接入`;
    $('onboardingDesc').textContent = `当前默认「${active?.name || '未设置'}」尚未填写 Key，可直接一键切换到本机已就绪的「${topPick.name}」开始使用。`;

    for (const p of readyList.slice(0, 3)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = p.id === topPick.id ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
      btn.textContent = `⚡ 一键使用 ${p.name}`;
      btn.addEventListener('click', () => quickSwitchProvider(p.id));
      actionsEl.appendChild(btn);
    }
  } else {
    banner.classList.remove('has-detected');
    $('onboardingTitle').textContent = `当前「${active?.name || 'AI 接入'}」待配置`;
    $('onboardingDesc').textContent = '填写任意预置 API Key（如 DeepSeek / OpenAI / Gemini），或配置本机 CLI 即可开始使用。';
  }

  const cfgBtn = document.createElement('button');
  cfgBtn.type = 'button';
  cfgBtn.className = 'btn btn-secondary btn-sm';
  cfgBtn.textContent = '打开接入设置';
  cfgBtn.addEventListener('click', openProviderModal);
  actionsEl.appendChild(cfgBtn);

  banner.classList.remove('hidden');
}

async function quickSwitchProvider(id) {
  try {
    await api('/api/providers/active', {
      method: 'PUT',
      body: JSON.stringify({ id })
    });
    await loadProviders();
    const chosen = state.providers.find((p) => p.id === id);
    showToast(`已切换为：${chosen?.name || id}`);
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderDetectedBar() {
  const bar = $('detectedBar');
  const ready = state.providers.filter((p) => isProviderReady(p));
  bar.innerHTML = '';

  const label = document.createElement('span');
  label.textContent = ready.length > 0 ? '本机已就绪（点击一键切换）：' : '暂未检测到本机 CLI 或环境变量，请在下方填写任意 API Key：';
  bar.appendChild(label);

  for (const p of ready) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'ready-chip';
    chip.textContent = p.id === state.activeProviderId ? `✓ ${p.name}（当前）` : `⚡ ${p.name}`;
    chip.addEventListener('click', async () => {
      await quickSwitchProvider(p.id);
      selectProviderForEdit(p.id);
    });
    bar.appendChild(chip);
  }
}

function openProviderModal() {
  $('providerModal').classList.remove('hidden');
  renderDetectedBar();
  renderProviderList();
  const initialId = state.editingProviderId || state.activeProviderId || state.providers[0]?.id;
  if (initialId) {
    selectProviderForEdit(initialId);
  }
}

function closeProviderModal() {
  $('providerModal').classList.add('hidden');
}

function renderProviderList() {
  const container = $('providerList');
  container.innerHTML = '';

  const cliProviders = state.providers.filter((p) => p.type === 'local-cli');
  const apiProviders = state.providers.filter((p) => p.type !== 'local-cli');

  const renderGroup = (title, list) => {
    if (list.length === 0) return;
    const h = document.createElement('div');
    h.className = 'provider-group-title';
    h.textContent = title;
    container.appendChild(h);

    for (const p of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `provider-item${state.editingProviderId === p.id ? ' selected' : ''}`;

      const top = document.createElement('div');
      top.className = 'provider-item-top';
      const nameSpan = document.createElement('span');
      nameSpan.textContent = p.name;
      top.appendChild(nameSpan);

      if (p.id === state.activeProviderId) {
        const badge = document.createElement('span');
        badge.className = 'badge-active';
        badge.textContent = '当前';
        top.appendChild(badge);
      }

      const sub = document.createElement('div');
      sub.className = 'provider-item-sub';
      const left = document.createElement('span');
      left.textContent = p.type === 'local-cli' ? `命令: ${p.command}` : p.model || p.type;
      const right = document.createElement('span');
      const ok = isProviderReady(p);
      right.className = ok ? 'status-tag-ok' : '';
      right.textContent = ok ? '已就绪' : (p.type === 'local-cli' ? '未检测到' : '待填 Key');
      sub.append(left, right);

      btn.append(top, sub);
      btn.addEventListener('click', () => selectProviderForEdit(p.id));
      container.appendChild(btn);
    }
  };

  renderGroup('本地 CLI 命令接入', cliProviders);
  renderGroup('远程 / 本地 API 接入', apiProviders);
}

function toggleProviderTypeFields(type) {
  const isCli = type === 'local-cli';
  $('apiFieldsGroup').classList.toggle('hidden', isCli);
  $('cliFieldsGroup').classList.toggle('hidden', !isCli);
}

function selectProviderForEdit(id) {
  const p = state.providers.find((item) => item.id === id);
  if (!p) return;
  state.editingProviderId = p.id;
  $('quickTemplates').classList.add('hidden');
  renderProviderList();

  $('provId').value = p.id;
  $('provName').value = p.name || '';
  $('provType').value = p.type || 'openai-compat';
  $('provDesc').value = p.description || '';
  toggleProviderTypeFields(p.type);

  $('provBaseUrl').value = p.baseUrl || '';
  $('provModel').value = p.model || '';
  $('provApiKeyEnv').value = p.apiKeyEnv || '';
  $('provApiKey').value = '';
  $('provRequireKey').checked = p.requireApiKey !== false;
  $('provKeyStatusHint').textContent = p.hasApiKey
    ? `已加密保存 (AES-256-GCM): ${p.apiKeyMasked}`
    : (p.statusText || '尚未配置 Key');
  $('clearApiKeyBtn').classList.toggle('hidden', !p.hasApiKey);

  $('provCommand').value = p.command || '';
  $('provInputMode').value = p.inputMode || 'stdin';
  $('provCliModel').value = p.model || '';
  $('provTimeout').value = p.timeoutMs || 120000;
  $('provArgs').value = Array.isArray(p.args) ? p.args.join('\n') : '';

  const pathBox = $('detectedPathBox');
  if (p.type === 'local-cli') {
    pathBox.classList.remove('hidden');
    if (p.detectedPath) {
      pathBox.classList.remove('missing');
      const sourceNote =
        p.detectedSource && p.detectedSource !== 'path' && p.detectedSource !== 'direct'
          ? '（非 PATH 目录自动发现，可直接启动）'
          : '';
      pathBox.textContent = `✓ 已自动探测到可执行文件${sourceNote}：${p.detectedPath}`;
    } else {
      pathBox.classList.add('missing');
      pathBox.textContent = `⚠ 未在 PATH 及常见 Windows 应用安装目录找到 "${p.command}"，若已安装请填写完整路径。`;
    }
  } else {
    pathBox.classList.add('hidden');
  }

  $('cliPreviewBox').classList.remove('hidden');
  $('cliPreviewCmd').textContent = `node bin/ai-cli.js call --provider ${p.id} --prompt "你好" --raw`;

  $('resetPresetBtn').classList.toggle('hidden', !p.isPreset);
  $('deleteProviderBtn').classList.toggle('hidden', Boolean(p.isPreset));
  $('testProviderBtn').disabled = false;
  $('providerTestResult').classList.add('hidden');
}

function applyCustomTemplate(tpl) {
  $('provType').value = tpl;
  toggleProviderTypeFields(tpl);
  $('detectedPathBox').classList.add('hidden');

  if (tpl === 'openai-compat') {
    $('provName').value = '自定义 OpenAI 兼容接口';
    $('provDesc').value = '自定义中转站或私有部署模型';
    $('provBaseUrl').value = 'https://api.openai.com/v1';
    $('provModel').value = 'gpt-4o-mini';
    $('provRequireKey').checked = true;
  } else if (tpl === 'gemini-api') {
    $('provName').value = '自定义 Gemini API';
    $('provDesc').value = 'Google Gemini REST API';
    $('provBaseUrl').value = 'https://generativelanguage.googleapis.com/v1beta';
    $('provModel').value = 'gemini-2.5-flash';
    $('provRequireKey').checked = true;
  } else if (tpl === 'local-cli') {
    $('provName').value = '自定义本地 CLI';
    $('provDesc').value = '通过本地命令行调用 AI';
    $('provCommand').value = 'agy';
    $('provInputMode').value = 'args';
    $('provArgs').value = '-p\n{{full_prompt}}\n--output-format\ntext';
  }
}

function startNewCustomProvider() {
  state.editingProviderId = null;
  renderProviderList();
  $('quickTemplates').classList.remove('hidden');
  $('cliPreviewBox').classList.add('hidden');
  $('detectedPathBox').classList.add('hidden');

  $('provId').value = '';
  $('provApiKeyEnv').value = '';
  $('provApiKey').value = '';
  $('provCliModel').value = '';
  $('provTimeout').value = 120000;
  $('provKeyStatusHint').textContent = '新建自定义配置';
  $('clearApiKeyBtn').classList.add('hidden');
  applyCustomTemplate('openai-compat');

  $('resetPresetBtn').classList.add('hidden');
  $('deleteProviderBtn').classList.add('hidden');
  $('testProviderBtn').disabled = false;
  $('providerTestResult').classList.add('hidden');
}

async function saveProviderInternal(setActive = false, { silent = false } = {}) {
  const type = $('provType').value;
  const isCli = type === 'local-cli';

  const payload = {
    id: $('provId').value || undefined,
    name: $('provName').value.trim(),
    type,
    description: $('provDesc').value.trim(),
    setActive
  };

  if (!payload.name) {
    showToast('请填写配置名称', true);
    return null;
  }

  if (isCli) {
    payload.command = $('provCommand').value.trim();
    payload.inputMode = $('provInputMode').value;
    payload.model = $('provCliModel').value.trim();
    payload.timeoutMs = Number($('provTimeout').value) || 120000;
    payload.args = $('provArgs')
      .value.split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  } else {
    payload.baseUrl = $('provBaseUrl').value.trim();
    payload.model = $('provModel').value.trim();
    payload.apiKeyEnv = $('provApiKeyEnv').value.trim();
    payload.requireApiKey = $('provRequireKey').checked;
    const rawKey = $('provApiKey').value.trim();
    if (rawKey) {
      payload.apiKey = rawKey;
    }
  }

  try {
    const data = await api('/api/providers', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    state.providers = data.providers;
    state.activeProviderId = data.activeProviderId;
    renderActiveProviderPill();
    renderOnboardingBanner();
    renderDetectedBar();
    selectProviderForEdit(data.provider.id);
    if (!silent) {
      showToast(setActive ? '已保存并设为当前 AI 接入' : '配置已保存');
    }
    return data.provider;
  } catch (err) {
    showToast(err.message, true);
    return null;
  }
}

async function handleTestProvider() {
  const box = $('providerTestResult');
  box.className = 'test-result';
  box.textContent = '正在保存当前表单并通过统一 CLI 发送连通性测试...';
  box.classList.remove('hidden');

  const saved = await saveProviderInternal(false, { silent: true });
  const targetId = saved?.id || state.editingProviderId;
  if (!targetId) {
    box.className = 'test-result err';
    box.textContent = '✕ 请先填写有效的配置信息再测试';
    return;
  }

  try {
    const data = await api(`/api/providers/${encodeURIComponent(targetId)}/test`, {
      method: 'POST'
    });
    box.className = 'test-result ok';
    box.textContent = `✓ 连接成功！模型: ${data.result.model || '-'} · 耗时 ${data.result.durationMs}ms · 返回: "${data.result.content.slice(0, 60)}"`;
  } catch (err) {
    box.className = 'test-result err';
    box.textContent = `✕ 测试失败：${err.message}`;
  }
}

async function handleResetPreset() {
  if (!state.editingProviderId) return;
  try {
    const data = await api(`/api/providers/${encodeURIComponent(state.editingProviderId)}/reset`, {
      method: 'POST'
    });
    state.providers = data.providers;
    state.activeProviderId = data.activeProviderId;
    renderActiveProviderPill();
    renderOnboardingBanner();
    renderDetectedBar();
    selectProviderForEdit(state.editingProviderId);
    showToast('已重置为内置默认参数');
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleDeleteProvider() {
  if (!state.editingProviderId) return;
  try {
    const data = await api(`/api/providers/${encodeURIComponent(state.editingProviderId)}`, {
      method: 'DELETE'
    });
    state.providers = data.providers;
    state.activeProviderId = data.activeProviderId;
    renderActiveProviderPill();
    renderOnboardingBanner();
    renderDetectedBar();
    if (state.providers[0]) {
      selectProviderForEdit(state.providers[0].id);
    } else {
      startNewCustomProvider();
    }
    showToast('已删除自定义配置');
  } catch (err) {
    showToast(err.message, true);
  }
}

// ==================== Guided Workflow ====================

async function startGuidedSession() {
  const requirement = $('requirementInput').value.trim();
  if (!requirement) {
    showToast('请先输入你的需求描述', true);
    $('requirementInput').focus();
    return;
  }

  const active = state.providers.find((p) => p.id === state.activeProviderId);
  if (!isProviderReady(active)) {
    showToast('当前 AI 接入尚未就绪，请先配置或切换为已就绪的接入', true);
    openProviderModal();
    return;
  }

  const depthInfo = DEPTH_META[state.depth] || DEPTH_META.medium;
  setLoading(true, `正在通过 ${active.name} 按「${depthInfo.label}」思考强度规划引导步骤...`);
  try {
    const data = await api('/api/session/start', {
      method: 'POST',
      body: JSON.stringify({
        requirement,
        category: state.category,
        depth: state.depth,
        optionTone: state.optionTone,
        providerId: state.activeProviderId
      })
    });

    state.requirement = requirement;
    state.category = data.category || state.category;
    state.depth = data.depth || state.depth;
    state.optionTone = data.optionTone || state.optionTone;
    state.understanding = data.understanding || '';
    state.roadmap = data.roadmap || [];
    state.stepHistory = [data.step];
    state.answers = [];
    state.currentStepIndex = 0;
    state.currentSelected = new Set();
    state.conflictDiagnosis = null;
    state.conflictSelections = {};
    state.conflictResolutions = [];
    state.explainCache = {};
    state.result = null;
    state.currentHistoryId = null;
    state.currentRevisions = [];
    state.lastChangeNote = '';
    setDirty(false);

    setStage('guide');
    renderGuideView();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    setLoading(false);
  }
}

function renderRoadmapInto(barEl, { activePhase = 'step' } = {}) {
  barEl.innerHTML = '';

  const totalSteps = Math.max(state.roadmap.length, state.stepHistory.length);
  for (let i = 0; i < totalSteps; i++) {
    const title =
      state.stepHistory[i]?.dimension ||
      state.roadmap[i]?.title ||
      `步骤 ${i + 1}`;
    const item = document.createElement('div');
    item.className = 'roadmap-item';
    if (activePhase === 'conflict' || i < state.currentStepIndex) {
      item.classList.add('done');
      if (state.stepHistory[i]) {
        item.title = '点击返回修改这一步';
        item.addEventListener('click', () => {
          setStage('guide');
          jumpToStep(i);
        });
      }
    } else if (activePhase === 'step' && i === state.currentStepIndex) {
      item.classList.add('active');
    }
    item.textContent = `${i + 1}. ${title}`;
    barEl.appendChild(item);

    const sep = document.createElement('span');
    sep.className = 'roadmap-sep';
    sep.textContent = '→';
    barEl.appendChild(sep);
  }

  const conflictItem = document.createElement('div');
  conflictItem.className = `roadmap-item${activePhase === 'conflict' ? ' active' : ''}`;
  conflictItem.textContent = '冲突诊断';
  barEl.appendChild(conflictItem);

  const sep2 = document.createElement('span');
  sep2.className = 'roadmap-sep';
  sep2.textContent = '→';
  barEl.appendChild(sep2);

  const finalItem = document.createElement('div');
  finalItem.className = 'roadmap-item';
  finalItem.textContent = '最终提示词';
  barEl.appendChild(finalItem);
}

function renderRoadmap() {
  const totalSteps = Math.max(state.roadmap.length, state.stepHistory.length);
  const pct = Math.min(82, Math.round(((state.currentStepIndex + 1) / (totalSteps + 2)) * 100));
  $('progressFill').style.width = `${pct}%`;
  renderRoadmapInto($('roadmapBar'), { activePhase: 'step' });
}

function renderSpecList(containerEl, answers) {
  containerEl.innerHTML = '';
  const valid = answers.filter((a) => a && !a.skipped && (a.selected?.length || a.custom));
  if (valid.length === 0) {
    containerEl.innerHTML = '<div class="empty-muted">你每完成一步选择，都会实时沉淀在这里。</div>';
    return;
  }

  for (const ans of valid) {
    const box = document.createElement('div');
    box.className = 'spec-item';
    const dim = document.createElement('div');
    dim.className = 'spec-item-dim';
    dim.textContent = ans.dimension;
    const val = document.createElement('div');
    val.className = 'spec-item-val';
    const parts = [];
    if (ans.selected?.length) parts.push(ans.selected.join(' · '));
    if (ans.custom) parts.push(`补充：${ans.custom}`);
    val.textContent = parts.join(' ｜ ');
    box.append(dim, val);
    containerEl.appendChild(box);
  }
}

function toggleOptionByIndex(idx) {
  const step = state.stepHistory[state.currentStepIndex];
  if (!step || !step.options[idx]) return;
  const label = step.options[idx].label;

  if (step.allowMultiple) {
    if (state.currentSelected.has(label)) {
      state.currentSelected.delete(label);
    } else {
      state.currentSelected.add(label);
    }
  } else {
    if (state.currentSelected.has(label)) {
      state.currentSelected.clear();
    } else {
      state.currentSelected = new Set([label]);
    }
  }
  renderOptionSelectionState();
}

function renderGuideView() {
  const step = state.stepHistory[state.currentStepIndex];
  if (!step) return;

  renderRoadmap();
  $('understandingBanner').textContent = `AI 理解：${state.understanding}`;
  $('specOriginText').textContent = state.requirement;

  const priorAnswers = state.answers.slice(0, state.currentStepIndex);
  $('specCount').textContent = `${priorAnswers.filter((a) => !a.skipped).length} 项选择`;
  renderSpecList($('specList'), priorAnswers);

  const depthInfo = DEPTH_META[state.depth] || DEPTH_META.medium;
  const toneInfo = OPTION_TONE_META[state.optionTone] || OPTION_TONE_META.normal;
  $('stepDimensionBadge').textContent = `第 ${state.currentStepIndex + 1} / ${Math.max(state.roadmap.length, state.stepHistory.length)} 步 · ${step.dimension}`;
  $('stepModeBadge').textContent = `${step.allowMultiple ? '可多选' : '单选'} · 强度：${depthInfo.label} · 描述：${toneInfo.label}`;
  $('stepQuestionTitle').textContent = step.question;
  $('stepQuestionReason').textContent = step.reason || '';

  const existing = state.answers[state.currentStepIndex];
  state.currentSelected = new Set(existing?.selected || []);
  $('customAnswerInput').value = existing?.custom || '';

  const grid = $('optionsGrid');
  grid.innerHTML = '';
  step.options.forEach((opt, idx) => {
    const card = document.createElement('div');
    card.className = `option-card${state.currentSelected.has(opt.label) ? ' selected' : ''}`;
    card.setAttribute('role', 'button');
    card.tabIndex = 0;

    const top = document.createElement('div');
    top.className = 'option-top';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'option-title-wrap';
    const keyBadge = document.createElement('span');
    keyBadge.className = 'option-key';
    keyBadge.textContent = String(idx + 1);
    const label = document.createElement('span');
    label.className = 'option-label';
    label.textContent = opt.label;
    titleWrap.append(keyBadge, label);
    top.appendChild(titleWrap);

    const rightMeta = document.createElement('div');
    rightMeta.className = 'option-right-meta';
    if (opt.tag) {
      const tag = document.createElement('span');
      tag.className = 'option-tag';
      tag.textContent = opt.tag;
      rightMeta.appendChild(tag);
    }
    const explainBtn = document.createElement('button');
    explainBtn.type = 'button';
    explainBtn.className = 'option-explain-btn';
    explainBtn.textContent = '? 解释';
    explainBtn.title = '让 AI 解释这个选项并继续追问';
    explainBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openExplainModal({
        cacheKey: `step:${state.currentStepIndex}:${opt.label}`,
        dimension: step.dimension,
        question: step.question,
        option: opt,
        siblingOptions: step.options,
        onSelect: () => {
          if (!state.currentSelected.has(opt.label)) {
            toggleOptionByIndex(idx);
          }
        }
      });
    });
    rightMeta.appendChild(explainBtn);
    top.appendChild(rightMeta);

    card.appendChild(top);

    if (opt.description) {
      const desc = document.createElement('div');
      desc.className = 'option-desc';
      desc.textContent = opt.description;
      card.appendChild(desc);
    }

    card.addEventListener('click', () => toggleOptionByIndex(idx));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleOptionByIndex(idx);
      }
    });
    grid.appendChild(card);
  });

  $('prevStepBtn').disabled = state.currentStepIndex === 0;
  const isLastPlanned = state.currentStepIndex >= state.roadmap.length - 1;
  $('earlySynthesizeBtn').classList.toggle('hidden', state.currentStepIndex === 0 || isLastPlanned);
  $('nextStepBtn').textContent = isLastPlanned ? '进入冲突诊断 →' : '下一步 →';
}

function renderOptionSelectionState() {
  const step = state.stepHistory[state.currentStepIndex];
  const cards = $('optionsGrid').querySelectorAll('.option-card');
  cards.forEach((card, idx) => {
    const opt = step.options[idx];
    card.classList.toggle('selected', state.currentSelected.has(opt.label));
  });
}

function jumpToStep(index) {
  if (index < 0 || index >= state.stepHistory.length) return;
  state.currentStepIndex = index;
  renderGuideView();
}

function collectCurrentAnswer(skipped = false) {
  const step = state.stepHistory[state.currentStepIndex];
  const selected = skipped ? [] : Array.from(state.currentSelected);
  const custom = skipped ? '' : $('customAnswerInput').value.trim();

  if (!skipped && selected.length === 0 && !custom) {
    return null;
  }

  return {
    dimension: step.dimension,
    question: step.question,
    selected,
    custom,
    skipped
  };
}

async function advanceStep({ skipped = false, forceSynthesize = false } = {}) {
  const answer = collectCurrentAnswer(skipped);
  if (!skipped && !forceSynthesize && !answer) {
    showToast('请至少选择一个选项、填写自定义补充，或点击「跳过此步」', true);
    return;
  }

  const prevAnswer = state.answers[state.currentStepIndex];
  const answerChanged = !prevAnswer || JSON.stringify(prevAnswer) !== JSON.stringify(answer);

  if (answer) {
    state.answers[state.currentStepIndex] = answer;
  }
  if (answerChanged) {
    state.answers = state.answers.slice(0, state.currentStepIndex + 1);
    state.stepHistory = state.stepHistory.slice(0, state.currentStepIndex + 1);
  }

  const nextIndex = state.currentStepIndex + 1;
  const isDone = forceSynthesize || nextIndex >= state.roadmap.length;

  if (isDone) {
    await runConflictDiagnosis();
    return;
  }

  if (state.stepHistory[nextIndex]) {
    state.currentStepIndex = nextIndex;
    renderGuideView();
    return;
  }

  setLoading(true, '正在结合你的选择生成下一步引导...');
  try {
    const data = await api('/api/session/next', {
      method: 'POST',
      body: JSON.stringify({
        requirement: state.requirement,
        category: state.category,
        depth: state.depth,
        optionTone: state.optionTone,
        understanding: state.understanding,
        roadmap: state.roadmap,
        answers: state.answers,
        providerId: state.activeProviderId
      })
    });

    if (data.readyToSynthesize || !data.step) {
      await runConflictDiagnosis();
      return;
    }

    state.stepHistory.push(data.step);
    state.currentStepIndex = state.stepHistory.length - 1;
    renderGuideView();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    setLoading(false);
  }
}

async function runExtraDeepDive() {
  setLoading(true, '正在为你挖掘一个更深入的精化维度...');
  try {
    const data = await api('/api/session/next', {
      method: 'POST',
      body: JSON.stringify({
        requirement: state.requirement,
        category: state.category,
        depth: state.depth,
        optionTone: state.optionTone,
        understanding: state.understanding,
        roadmap: state.roadmap,
        answers: state.answers,
        extraDeepDive: true,
        providerId: state.activeProviderId
      })
    });

    if (!data.step) {
      showToast('当前需求已经足够清晰，无需继续深挖');
      return;
    }

    state.roadmap.push({
      id: `deep_${state.roadmap.length + 1}`,
      title: data.step.dimension,
      goal: data.step.reason || '深入精化'
    });
    state.stepHistory.push(data.step);
    state.currentStepIndex = state.stepHistory.length - 1;
    setStage('guide');
    renderGuideView();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    setLoading(false);
  }
}

async function runConflictDiagnosis() {
  setLoading(true, '正在检查原始需求与各轮选择之间是否存在冲突...');
  try {
    const data = await api('/api/session/diagnose', {
      method: 'POST',
      body: JSON.stringify({
        requirement: state.requirement,
        category: state.category,
        optionTone: state.optionTone,
        understanding: state.understanding,
        answers: state.answers,
        providerId: state.activeProviderId
      })
    });

    state.conflictDiagnosis = data;
    state.conflictSelections = {};
    // Pre-select the first (typically recommended) resolution for each conflict so user can confirm fast or switch
    for (const c of data.conflicts || []) {
      const rec = c.resolutions.find((r) => /推荐/.test(r.tag || '')) || c.resolutions[0];
      state.conflictSelections[c.id] = {
        chosen: rec ? rec.label : '',
        custom: ''
      };
    }

    setStage('conflict');
    renderConflictView();
  } catch (err) {
    showToast(`冲突诊断失败（${err.message}），你可重试或直接生成`, true);
  } finally {
    setLoading(false);
  }
}

function renderConflictView() {
  const diag = state.conflictDiagnosis;
  if (!diag) return;

  renderRoadmapInto($('conflictRoadmapBar'), { activePhase: 'conflict' });
  $('conflictProgressFill').style.width = '88%';
  $('conflictOriginText').textContent = state.requirement;
  const validAnswers = state.answers.filter((a) => a && !a.skipped);
  $('conflictSpecCount').textContent = `${validAnswers.length} 项`;
  renderSpecList($('conflictSpecList'), state.answers);

  const conflicts = diag.conflicts || [];
  const hasConflicts = Boolean(diag.hasConflicts && conflicts.length > 0);

  $('conflictHeading').textContent = hasConflicts
    ? `生成前发现 ${conflicts.length} 处需求冲突或张力`
    : '需求一致性检查通过';
  $('conflictSummary').textContent = diag.summary || '';
  $('conflictCleanBox').classList.toggle('hidden', hasConflicts);
  $('skipConflictBtn').classList.toggle('hidden', !hasConflicts);
  $('confirmConflictBtn').textContent = hasConflicts
    ? '确认裁决并生成最终提示词 →'
    : '生成最终提示词 →';

  const list = $('conflictList');
  list.innerHTML = '';
  if (!hasConflicts) return;

  conflicts.forEach((c, cIdx) => {
    const block = document.createElement('div');
    block.className = 'conflict-block';

    const head = document.createElement('div');
    head.className = 'conflict-block-head';
    const sev = document.createElement('span');
    sev.className = `severity-badge ${c.severity === 'high' ? 'high' : 'medium'}`;
    sev.textContent = c.severity === 'high' ? '明显冲突' : '轻度张力';
    const title = document.createElement('h3');
    title.className = 'conflict-block-title';
    title.textContent = `${cIdx + 1}. ${c.title}`;
    head.append(sev, title);
    block.appendChild(head);

    if (Array.isArray(c.between) && c.between.length > 0) {
      const betweenEl = document.createElement('div');
      betweenEl.className = 'conflict-between';
      c.between.forEach((src, i) => {
        if (i > 0) {
          const vs = document.createElement('span');
          vs.className = 'conflict-vs';
          vs.textContent = 'VS';
          betweenEl.appendChild(vs);
        }
        const tag = document.createElement('span');
        tag.className = 'conflict-source-tag';
        tag.textContent = src;
        betweenEl.appendChild(tag);
      });
      block.appendChild(betweenEl);
    }

    if (c.explanation) {
      const exp = document.createElement('p');
      exp.className = 'conflict-explanation';
      exp.textContent = c.explanation;
      block.appendChild(exp);
    }

    const resGrid = document.createElement('div');
    resGrid.className = 'resolution-grid';
    const currentSel = state.conflictSelections[c.id] || { chosen: '', custom: '' };

    for (const res of c.resolutions) {
      const card = document.createElement('div');
      card.className = `option-card${currentSel.chosen === res.label ? ' selected' : ''}`;
      card.setAttribute('role', 'button');
      card.tabIndex = 0;

      const selectResolution = () => {
        state.conflictSelections[c.id] = {
          ...(state.conflictSelections[c.id] || { custom: '' }),
          chosen: res.label
        };
        resGrid.querySelectorAll('.option-card').forEach((el, idx) => {
          el.classList.toggle('selected', c.resolutions[idx].label === res.label);
        });
      };

      const top = document.createElement('div');
      top.className = 'option-top';
      const label = document.createElement('span');
      label.className = 'option-label';
      label.textContent = res.label;
      top.appendChild(label);

      const rightMeta = document.createElement('div');
      rightMeta.className = 'option-right-meta';
      if (res.tag) {
        const tag = document.createElement('span');
        tag.className = 'option-tag';
        tag.textContent = res.tag;
        rightMeta.appendChild(tag);
      }
      const explainBtn = document.createElement('button');
      explainBtn.type = 'button';
      explainBtn.className = 'option-explain-btn';
      explainBtn.textContent = '? 解释';
      explainBtn.title = '让 AI 解释这个裁决方案并继续追问';
      explainBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openExplainModal({
          cacheKey: `conflict:${c.id}:${res.label}`,
          dimension: `冲突裁决 · ${c.title}`,
          question: c.explanation || c.title,
          option: res,
          siblingOptions: c.resolutions,
          onSelect: selectResolution
        });
      });
      rightMeta.appendChild(explainBtn);
      top.appendChild(rightMeta);
      card.appendChild(top);

      if (res.description) {
        const desc = document.createElement('div');
        desc.className = 'option-desc';
        desc.style.paddingLeft = '0';
        desc.textContent = res.description;
        card.appendChild(desc);
      }

      card.addEventListener('click', selectResolution);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectResolution();
        }
      });

      resGrid.appendChild(card);
    }
    block.appendChild(resGrid);

    const customInput = document.createElement('input');
    customInput.type = 'text';
    customInput.className = 'resolution-custom-input';
    customInput.placeholder = '或输入你的自定义取舍说明（可选）...';
    customInput.value = currentSel.custom || '';
    customInput.addEventListener('input', (e) => {
      state.conflictSelections[c.id] = {
        ...(state.conflictSelections[c.id] || { chosen: '' }),
        custom: e.target.value
      };
    });
    block.appendChild(customInput);

    list.appendChild(block);
  });
}

function collectConflictResolutions() {
  const conflicts = state.conflictDiagnosis?.conflicts || [];
  return conflicts.map((c) => {
    const sel = state.conflictSelections[c.id] || { chosen: '', custom: '' };
    return {
      id: c.id,
      title: c.title,
      between: c.between || [],
      chosen: sel.chosen || '',
      custom: (sel.custom || '').trim()
    };
  });
}

// ==================== Option Explain Mini-Chat ====================

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatInlineMarkdown(escapedText) {
  // Protect inline code spans first so bold/italic won't mutate code contents
  const codeSpans = [];
  let text = escapedText.replace(/`([^`\n]+)`/g, (_m, code) => {
    const idx = codeSpans.length;
    codeSpans.push(`<code>${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  text = text
    .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+?)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');

  return text.replace(/\u0000CODE(\d+)\u0000/g, (_m, i) => codeSpans[Number(i)] || '');
}

/**
 * 100% XSS-safe lightweight Markdown -> HTML renderer (escapes HTML before formatting).
 */
function renderSafeMarkdown(rawText) {
  const normalized = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return '';

  // 1. Extract fenced code blocks first
  const codeBlocks = [];
  const withPlaceholders = normalized.replace(/```[^\n]*\n([\s\S]*?)```/g, (_m, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre class="md-pre"><code>${escapeHtml(code.replace(/\n$/, ''))}</code></pre>`);
    return `\n\u0000BLOCK${idx}\u0000\n`;
  });

  const lines = withPlaceholders.split('\n');
  const html = [];
  let listType = null; // 'ul' | 'ol' | null
  let paraLines = [];

  const flushParagraph = () => {
    if (paraLines.length === 0) return;
    const content = paraLines.map((l) => formatInlineMarkdown(escapeHtml(l))).join('<br />');
    html.push(`<p>${content}</p>`);
    paraLines = [];
  };

  const closeList = () => {
    if (listType) {
      html.push(`</${listType}>`);
      listType = null;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      flushParagraph();
      closeList();
      continue;
    }

    const blockMatch = line.match(/^\u0000BLOCK(\d+)\u0000$/);
    if (blockMatch) {
      flushParagraph();
      closeList();
      html.push(codeBlocks[Number(blockMatch[1])] || '');
      continue;
    }

    if (/^[-*_]{3,}$/.test(line)) {
      flushParagraph();
      closeList();
      html.push('<hr class="md-hr" />');
      continue;
    }

    const headingMatch = line.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      flushParagraph();
      closeList();
      html.push(`<div class="md-h">${formatInlineMarkdown(escapeHtml(headingMatch[1]))}</div>`);
      continue;
    }

    const quoteMatch = line.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      flushParagraph();
      closeList();
      html.push(`<blockquote class="md-quote">${formatInlineMarkdown(escapeHtml(quoteMatch[1]))}</blockquote>`);
      continue;
    }

    const ulMatch = line.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      flushParagraph();
      if (listType !== 'ul') {
        closeList();
        listType = 'ul';
        html.push('<ul class="md-list">');
      }
      html.push(`<li>${formatInlineMarkdown(escapeHtml(ulMatch[1]))}</li>`);
      continue;
    }

    const olMatch = line.match(/^\d+[.)、]\s+(.+)$/);
    if (olMatch) {
      flushParagraph();
      if (listType !== 'ol') {
        closeList();
        listType = 'ol';
        html.push('<ol class="md-list">');
      }
      html.push(`<li>${formatInlineMarkdown(escapeHtml(olMatch[1]))}</li>`);
      continue;
    }

    closeList();
    paraLines.push(line);
  }

  flushParagraph();
  closeList();
  return html.join('');
}

let explainTimerInterval = null;
let explainStartedAt = 0;

function openExplainModal(ctx) {
  state.explainContext = ctx;
  $('explainOptionTitle').textContent = ctx.option.label;
  $('explainOptionContext').textContent = `${ctx.dimension || '选项咨询'}${ctx.option.description ? ` · ${ctx.option.description}` : ''}`;
  $('explainFollowupInput').value = '';
  $('explainModal').classList.remove('hidden');

  const existing = state.explainCache[ctx.cacheKey];
  if (Array.isArray(existing) && existing.length > 0 && !existing.every((m) => m.isError)) {
    renderExplainMessages();
    $('explainFollowupInput').focus();
    return;
  }

  state.explainCache[ctx.cacheKey] = [];
  renderExplainMessages();
  sendExplainTurn(null);
}

function closeExplainModal() {
  clearInterval(explainTimerInterval);
  $('explainModal').classList.add('hidden');
}

function renderExplainMessages() {
  const container = $('explainMessages');
  container.innerHTML = '';
  const ctx = state.explainContext;
  if (!ctx) return;

  const list = state.explainCache[ctx.cacheKey] || [];
  for (const msg of list) {
    const bubble = document.createElement('div');
    bubble.className = `chat-msg ${msg.role}`;

    if (msg.role === 'assistant') {
      const body = document.createElement('div');
      body.className = 'md-body';
      body.innerHTML = renderSafeMarkdown(msg.content);
      bubble.appendChild(body);
    } else {
      bubble.textContent = msg.content;
    }

    if (msg.metaText) {
      const meta = document.createElement('div');
      meta.className = 'chat-msg-meta tabular';
      meta.textContent = msg.metaText;
      bubble.appendChild(meta);
    }
    container.appendChild(bubble);
  }

  if (state.explainBusy) {
    const thinking = document.createElement('div');
    thinking.className = 'chat-msg thinking';
    const sp = document.createElement('span');
    sp.className = 'spinner';
    const txt = document.createElement('span');
    txt.id = 'explainThinkingLabel';
    txt.className = 'tabular';
    const elapsed = explainStartedAt ? ((Date.now() - explainStartedAt) / 1000).toFixed(1) : '0.0';
    txt.textContent = `AI 正在极速整理通俗解释... (${elapsed}s)`;
    thinking.append(sp, txt);
    container.appendChild(thinking);
  }

  container.scrollTop = container.scrollHeight;
}

async function sendExplainTurn(userText) {
  const ctx = state.explainContext;
  if (!ctx || state.explainBusy) return;

  const list = state.explainCache[ctx.cacheKey] || (state.explainCache[ctx.cacheKey] = []);
  const isInitial = !userText;

  if (userText) {
    list.push({ role: 'user', content: userText });
  }

  state.explainBusy = true;
  explainStartedAt = Date.now();
  clearInterval(explainTimerInterval);
  explainTimerInterval = setInterval(() => {
    const lbl = document.getElementById('explainThinkingLabel');
    if (lbl) {
      lbl.textContent = `AI 正在极速整理通俗解释... (${((Date.now() - explainStartedAt) / 1000).toFixed(1)}s)`;
    }
  }, 100);
  $('explainSendBtn').disabled = true;
  renderExplainMessages();

  try {
    const payloadMessages = isInitial
      ? []
      : list.filter((m) => !m.isError).map((m) => ({ role: m.role, content: m.content }));

    const data = await api('/api/session/explain', {
      method: 'POST',
      body: JSON.stringify({
        requirement: state.requirement,
        understanding: state.understanding,
        dimension: ctx.dimension,
        question: ctx.question,
        option: ctx.option,
        siblingOptions: ctx.siblingOptions || [],
        answers: state.answers,
        messages: payloadMessages,
        providerId: state.activeProviderId
      })
    });

    const sec = data.meta?.durationMs ? `${(data.meta.durationMs / 1000).toFixed(1)}s` : '';
    list.push({
      role: 'assistant',
      content: data.reply,
      metaText: data.meta ? `${data.meta.providerName}${sec ? ` · ${sec}` : ''}` : ''
    });
  } catch (err) {
    list.push({
      role: 'assistant',
      content: `解释获取失败：${err.message}`,
      isError: true
    });
  } finally {
    clearInterval(explainTimerInterval);
    state.explainBusy = false;
    $('explainSendBtn').disabled = false;
    renderExplainMessages();
    $('explainFollowupInput').focus();
  }
}

async function runSynthesize() {
  setLoading(true, '正在根据你的全部选择合成最终提示词...');
  try {
    const data = await api('/api/session/synthesize', {
      method: 'POST',
      body: JSON.stringify({
        requirement: state.requirement,
        category: state.category,
        understanding: state.understanding,
        answers: state.answers,
        conflictResolutions: state.conflictResolutions || [],
        style: state.style,
        targetLanguage: state.targetLanguage,
        historyId: state.currentHistoryId || undefined,
        project: state.currentProject || '默认项目',
        providerId: state.activeProviderId
      })
    });

    state.result = data;
    state.currentHistoryId = data.historyId || data.historyItem?.id || null;
    state.currentProject = data.historyItem?.project || state.currentProject || '默认项目';
    state.currentRevisions = data.historyItem?.revisions || [];
    state.lastChangeNote = '';
    setDirty(false);
    setStage('result');
    renderResultView();
    refreshProjectsDatalist();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    setLoading(false);
  }
}

function setDirty(isDirty) {
  state.dirty = Boolean(isDirty);
  $('unsavedBadge').classList.toggle('hidden', !state.dirty);
  $('savePromptBtn').classList.toggle('btn-save-dirty', state.dirty);
  $('savePromptBtn').textContent = state.dirty ? '保存修改' : '保存';
}

function renderRevisions() {
  const section = $('revisionsSection');
  const list = $('revisionsList');
  const revs = state.currentRevisions || [];
  if (revs.length <= 1) {
    section.classList.add('hidden');
    return;
  }
  section.classList.remove('hidden');
  $('revisionsCount').textContent = `${revs.length} 个版本`;
  list.innerHTML = '';

  for (const rev of [...revs].reverse()) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'revision-item';

    const top = document.createElement('div');
    top.className = 'revision-item-top';
    const timeStr = rev.savedAt ? new Date(rev.savedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '';
    const vSpan = document.createElement('span');
    vSpan.className = 'tabular';
    vSpan.textContent = `v${rev.version}`;
    const tSpan = document.createElement('span');
    tSpan.className = 'meta-hint tabular';
    tSpan.textContent = timeStr;
    top.append(vSpan, tSpan);

    const note = document.createElement('div');
    note.className = 'revision-item-note';
    note.textContent = rev.note || '已保存版本';

    btn.append(top, note);
    btn.addEventListener('click', () => {
      $('finalPromptOutput').value = rev.prompt || '';
      updatePromptStatsAndVars();
      setDirty(true);
      state.lastChangeNote = `恢复自 v${rev.version}`;
      showToast(`已载入 v${rev.version}（点击「保存修改」可保存为最新）`);
    });
    list.appendChild(btn);
  }
}

async function saveCurrentPrompt({ saveAsNew = false } = {}) {
  const prompt = $('finalPromptOutput').value.trim();
  if (!prompt) {
    showToast('提示词正文为空，无法保存', true);
    return;
  }
  const title = $('resultTitleInput').value.trim() || state.result?.title || '未命名提示词';
  const project = $('resultProjectInput').value.trim() || '默认项目';
  const note = state.lastChangeNote || (saveAsNew ? '另存为新提示词' : '手动编辑 / 微调保存');

  try {
    let data;
    if (!saveAsNew && state.currentHistoryId) {
      data = await api(`/api/history/${encodeURIComponent(state.currentHistoryId)}`, {
        method: 'PUT',
        body: JSON.stringify({
          title,
          project,
          prompt,
          style: state.style,
          targetLanguage: state.targetLanguage,
          summary: state.result?.summary || '',
          note
        })
      });
    } else {
      data = await api('/api/history', {
        method: 'POST',
        body: JSON.stringify({
          title,
          project,
          prompt,
          requirement: state.requirement,
          category: state.category,
          understanding: state.understanding,
          answers: state.answers,
          summary: state.result?.summary || '',
          highlights: state.result?.highlights || [],
          usageTips: state.result?.usageTips || [],
          style: state.style,
          targetLanguage: state.targetLanguage,
          providerName: state.result?.meta?.providerName || '',
          note
        })
      });
    }

    state.currentHistoryId = data.item.id;
    state.currentProject = data.item.project;
    state.currentRevisions = data.item.revisions || [];
    state.allHistoryItems = data.items || [];
    state.allProjects = data.projects || [];
    state.lastChangeNote = '';
    if (state.result) {
      state.result.title = data.item.title;
      state.result.prompt = data.item.prompt;
    }
    setDirty(false);
    renderRevisions();
    renderProjectsDatalist();
    showToast(saveAsNew ? `已另存到项目「${project}」` : `已保存到项目「${project}」（v${state.currentRevisions.length || 1}）`);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function refreshProjectsDatalist() {
  try {
    const data = await api('/api/history');
    state.allHistoryItems = data.items || [];
    state.allProjects = data.projects || [];
    renderProjectsDatalist();
  } catch {
    // ignore background fetch error
  }
}

function renderProjectsDatalist() {
  const dl = $('projectDatalist');
  if (!dl) return;
  dl.innerHTML = '';
  const names = new Set(['默认项目', ...(state.allProjects || []).map((p) => p.name)]);
  for (const name of names) {
    const opt = document.createElement('option');
    opt.value = name;
    dl.appendChild(opt);
  }
}

function updatePromptStatsAndVars() {
  const text = $('finalPromptOutput').value || '';
  const charCount = text.length;
  const estTokens = Math.max(1, Math.round(charCount * 0.6));
  $('promptStatsInfo').textContent = `${charCount} 字符 · 约 ${estTokens} tokens`;

  // Detect {{variable}} placeholders
  const matches = Array.from(text.matchAll(/\{\{\s*([^{}\n]+?)\s*\}\}/g));
  const uniqueVars = [...new Set(matches.map((m) => m[1].trim()))];

  const panel = $('varsPanel');
  const grid = $('varsGrid');
  if (uniqueVars.length === 0) {
    panel.classList.add('hidden');
    return;
  }

  panel.classList.remove('hidden');
  grid.innerHTML = '';
  for (const name of uniqueVars) {
    const wrap = document.createElement('div');
    wrap.className = 'var-field';
    const label = document.createElement('label');
    label.textContent = `{{${name}}}`;
    const input = document.createElement('input');
    input.type = 'text';
    input.dataset.varName = name;
    input.placeholder = `填入 ${name}...`;
    wrap.append(label, input);
    grid.appendChild(wrap);
  }
}

function renderCompareState() {
  $('promptCompareGrid').classList.toggle('split', state.compareOpen);
  $('compareOriginPane').classList.toggle('hidden', !state.compareOpen);
  $('compareFinalTitle').classList.toggle('hidden', !state.compareOpen);
  $('toggleCompareBtn').textContent = state.compareOpen ? '关闭对比' : '对比原需求';
}

function renderResultView() {
  if (!state.result) return;
  $('resultTitleInput').value = state.result.title || '最终提示词';
  $('resultProjectInput').value = state.currentProject || '默认项目';
  $('resultSummary').textContent = state.result.summary || '';
  $('finalPromptOutput').value = state.result.prompt || '';
  $('compareOriginText').textContent = state.requirement || '（无原始需求）';
  renderCompareState();
  renderRevisions();
  updatePromptStatsAndVars();

  const meta = state.result.meta;
  $('resultMetaInfo').textContent = meta
    ? `由 ${meta.providerName} (${meta.model || '-'}) 通过统一 CLI 生成 · 耗时 ${(meta.durationMs / 1000).toFixed(1)}s`
    : '';

  const fillList = (el, items, emptyText) => {
    el.innerHTML = '';
    if (!items || items.length === 0) {
      el.innerHTML = `<li>${emptyText}</li>`;
      return;
    }
    for (const item of items) {
      const li = document.createElement('li');
      li.textContent = item;
      el.appendChild(li);
    }
  };

  fillList($('resultHighlights'), state.result.highlights, '已融合全部选定条件');
  fillList($('resultTips'), state.result.usageTips, '直接复制发送给任意 AI 即可使用');
  renderSpecList($('resultChoicesList'), state.answers);

  document.querySelectorAll('#styleSegmented .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.style === state.style);
  });
  document.querySelectorAll('#langSegmented .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lang === state.targetLanguage);
  });
}

async function applyRefine(instruction) {
  const currentPrompt = $('finalPromptOutput').value.trim();
  if (!currentPrompt || !instruction.trim()) return;

  setLoading(true, '正在按要求微调提示词...');
  try {
    const data = await api('/api/session/refine', {
      method: 'POST',
      body: JSON.stringify({
        currentPrompt,
        instruction: instruction.trim(),
        requirement: state.requirement,
        answers: state.answers,
        providerId: state.activeProviderId
      })
    });
    state.result = {
      ...state.result,
      prompt: data.prompt,
      meta: data.meta
    };
    $('finalPromptOutput').value = data.prompt;
    $('customRefineInput').value = '';
    state.lastChangeNote = data.changeNote || `微调：${instruction.trim().slice(0, 24)}`;
    setDirty(true);
    updatePromptStatsAndVars();
    showToast(`${data.changeNote || '已完成微调'} · 可点击「保存修改」入库`);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    setLoading(false);
  }
}

async function copyText(text, successMsg = '已复制到剪贴板') {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg);
  } catch {
    const tmp = document.createElement('textarea');
    tmp.value = text;
    document.body.appendChild(tmp);
    tmp.select();
    document.execCommand('copy');
    tmp.remove();
    showToast(successMsg);
  }
}

// ==================== Project Management Drawer ====================

async function openHistoryDrawer() {
  $('historyDrawer').classList.remove('hidden');
  const container = $('historyList');
  container.innerHTML = '<div class="empty-muted">加载中...</div>';
  try {
    const data = await api('/api/history');
    state.allHistoryItems = data.items || [];
    state.allProjects = data.projects || [];
    renderProjectsDatalist();
    renderProjectFilterBar();
    renderHistoryItems();
  } catch (err) {
    container.innerHTML = '';
    const errEl = document.createElement('div');
    errEl.className = 'empty-muted';
    errEl.textContent = err.message;
    container.appendChild(errEl);
  }
}

function renderProjectFilterBar() {
  const bar = $('projectFilterBar');
  bar.innerHTML = '';

  const allChip = document.createElement('button');
  allChip.type = 'button';
  allChip.className = `project-filter-chip${state.selectedProjectFilter === '__all__' ? ' active' : ''}`;
  allChip.textContent = `全部 (${state.allHistoryItems.length})`;
  allChip.addEventListener('click', () => {
    state.selectedProjectFilter = '__all__';
    renderProjectFilterBar();
    renderHistoryItems();
  });
  bar.appendChild(allChip);

  for (const proj of state.allProjects) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `project-filter-chip${state.selectedProjectFilter === proj.name ? ' active' : ''}`;
    chip.textContent = `${proj.name} (${proj.count})`;
    chip.addEventListener('click', () => {
      state.selectedProjectFilter = proj.name;
      renderProjectFilterBar();
      renderHistoryItems();
    });
    bar.appendChild(chip);
  }
}

function renderHistoryItems() {
  const container = $('historyList');
  container.innerHTML = '';

  const q = (state.projectSearchQuery || '').trim().toLowerCase();
  const filtered = (state.allHistoryItems || []).filter((item) => {
    if (state.selectedProjectFilter !== '__all__' && (item.project || '默认项目') !== state.selectedProjectFilter) {
      return false;
    }
    if (!q) return true;
    const hay = `${item.title || ''} ${item.project || ''} ${item.requirement || ''} ${item.prompt || ''}`.toLowerCase();
    return hay.includes(q);
  });

  if (filtered.length === 0) {
    container.innerHTML = '<div class="empty-muted">暂无匹配的提示词项目记录。</div>';
    return;
  }

  for (const item of filtered) {
    const card = document.createElement('div');
    card.className = 'history-item';

    const badges = document.createElement('div');
    badges.className = 'history-item-badges';
    const projBadge = document.createElement('span');
    projBadge.className = 'proj-badge';
    projBadge.textContent = item.project || '默认项目';
    badges.appendChild(projBadge);

    const revCount = Array.isArray(item.revisions) && item.revisions.length > 0 ? item.revisions.length : 1;
    const verBadge = document.createElement('span');
    verBadge.className = 'ver-badge';
    verBadge.textContent = `v${revCount}`;
    badges.appendChild(verBadge);

    const top = document.createElement('div');
    top.className = 'history-item-top';
    const title = document.createElement('div');
    title.className = 'history-item-title';
    title.textContent = item.title || '未命名提示词';

    const actions = document.createElement('div');
    actions.className = 'history-item-actions';

    const pinBtn = document.createElement('button');
    pinBtn.type = 'button';
    pinBtn.className = `pin-btn${item.pinned ? ' pinned' : ''}`;
    pinBtn.title = item.pinned ? '取消置顶' : '置顶';
    pinBtn.textContent = item.pinned ? '★' : '☆';
    pinBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const res = await api(`/api/history/${encodeURIComponent(item.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ pinned: !item.pinned })
      });
      state.allHistoryItems = res.items || [];
      state.allProjects = res.projects || [];
      renderProjectFilterBar();
      renderHistoryItems();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-ghost btn-sm';
    delBtn.textContent = '删除';
    delBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const res = await api(`/api/history/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
      state.allHistoryItems = res.items || [];
      state.allProjects = res.projects || [];
      if (state.currentHistoryId === item.id) {
        state.currentHistoryId = null;
      }
      renderProjectFilterBar();
      renderHistoryItems();
    });

    actions.append(pinBtn, delBtn);
    top.append(title, actions);

    const req = document.createElement('div');
    req.className = 'history-item-req';
    req.textContent = `原始需求：${item.requirement || ''}`;

    const meta = document.createElement('div');
    meta.className = 'history-item-meta';
    const timeStr = (item.updatedAt || item.createdAt)
      ? new Date(item.updatedAt || item.createdAt).toLocaleString('zh-CN')
      : '';
    const provSpan = document.createElement('span');
    provSpan.textContent = item.providerName || '';
    const timeSpan = document.createElement('span');
    timeSpan.className = 'tabular';
    timeSpan.textContent = timeStr;
    meta.append(provSpan, timeSpan);

    card.append(badges, top, req, meta);
    card.addEventListener('click', () => {
      state.requirement = item.requirement || '';
      state.category = item.category || 'general';
      state.understanding = item.understanding || '';
      state.answers = item.answers || [];
      state.roadmap = state.answers.map((a, idx) => ({
        id: `dim_${idx + 1}`,
        title: a.dimension || `步骤 ${idx + 1}`,
        goal: a.question || ''
      }));
      state.stepHistory = [];
      state.currentStepIndex = 0;
      state.style = item.style || 'structured';
      state.targetLanguage = item.targetLanguage || 'zh';
      state.currentHistoryId = item.id;
      state.currentProject = item.project || '默认项目';
      state.currentRevisions = item.revisions || [];
      state.lastChangeNote = '';
      state.result = {
        title: item.title,
        prompt: item.prompt,
        summary: item.summary || `来自项目「${item.project || '默认项目'}」`,
        highlights: item.highlights || [],
        usageTips: item.usageTips || []
      };
      setDirty(false);
      $('historyDrawer').classList.add('hidden');
      setStage('result');
      renderResultView();
    });
    container.appendChild(card);
  }
}

// ==================== Event Wiring ====================

function bindEvents() {
  $('brandHome').addEventListener('click', () => setStage('start'));
  $('newSessionBtn').addEventListener('click', () => {
    $('requirementInput').value = '';
    state.currentHistoryId = null;
    state.currentRevisions = [];
    state.roadmap = [];
    state.stepHistory = [];
    state.answers = [];
    state.conflictDiagnosis = null;
    state.conflictSelections = {};
    state.conflictResolutions = [];
    state.lastChangeNote = '';
    setDirty(false);
    setStage('start');
    $('requirementInput').focus();
  });

  $('themeToggleBtn').addEventListener('click', () => {
    const curr = document.documentElement.getAttribute('data-theme') || 'dark';
    applyTheme(curr === 'dark' ? 'light' : 'dark');
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('explainModal').classList.contains('hidden')) {
        closeExplainModal();
        return;
      }
      if (!$('providerModal').classList.contains('hidden')) {
        closeProviderModal();
        return;
      }
      if (!$('historyDrawer').classList.contains('hidden')) {
        $('historyDrawer').classList.add('hidden');
        return;
      }
    }
    if (
      !$('explainModal').classList.contains('hidden') ||
      !$('providerModal').classList.contains('hidden') ||
      !$('loadingOverlay').classList.contains('hidden')
    ) {
      return;
    }

    if (state.stage === 'result' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveCurrentPrompt({ saveAsNew: false });
      return;
    }

    if (state.stage === 'start' && (e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      startGuidedSession();
      return;
    }

    if (state.stage === 'conflict' && (e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      state.conflictResolutions = collectConflictResolutions();
      runSynthesize();
      return;
    }

    if (state.stage === 'guide') {
      const tag = document.activeElement?.tagName;
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        advanceStep();
        return;
      }
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && /^[1-6]$/.test(e.key)) {
        toggleOptionByIndex(Number(e.key) - 1);
      }
    }
  });

  // Category chips
  $('categoryChips').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-chip');
    if (!btn) return;
    state.category = btn.dataset.category;
    $('categoryChips').querySelectorAll('.tab-chip').forEach((c) => {
      c.classList.toggle('active', c === btn);
    });
  });

  // Thinking depth chips
  $('depthChips').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-chip');
    if (!btn) return;
    state.depth = btn.dataset.depth;
    $('depthChips').querySelectorAll('.tab-chip').forEach((c) => {
      c.classList.toggle('active', c === btn);
    });
    const info = DEPTH_META[state.depth] || DEPTH_META.medium;
    $('depthHint').textContent = info.hint;
  });

  // Option description professionalism chips
  $('optionToneChips').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-chip');
    if (!btn) return;
    state.optionTone = btn.dataset.tone;
    $('optionToneChips').querySelectorAll('.tab-chip').forEach((c) => {
      c.classList.toggle('active', c === btn);
    });
    const info = OPTION_TONE_META[state.optionTone] || OPTION_TONE_META.normal;
    $('optionToneHint').textContent = info.hint;
  });

  // Examples
  $('exampleList').addEventListener('click', (e) => {
    const btn = e.target.closest('.example-item');
    if (!btn) return;
    $('requirementInput').value = btn.dataset.example;
    $('requirementInput').focus();
  });

  $('startGuideBtn').addEventListener('click', startGuidedSession);

  // Guided actions
  $('prevStepBtn').addEventListener('click', () => {
    if (state.currentStepIndex > 0) jumpToStep(state.currentStepIndex - 1);
  });
  $('skipStepBtn').addEventListener('click', () => advanceStep({ skipped: true }));
  $('earlySynthesizeBtn').addEventListener('click', () => advanceStep({ forceSynthesize: true }));
  $('nextStepBtn').addEventListener('click', () => advanceStep());

  // Conflict diagnosis actions
  $('conflictBackBtn').addEventListener('click', () => {
    if (state.stepHistory.length > 0) {
      state.currentStepIndex = state.stepHistory.length - 1;
      setStage('guide');
      renderGuideView();
    } else {
      setStage('start');
    }
  });
  $('reDiagnoseBtn').addEventListener('click', runConflictDiagnosis);
  $('skipConflictBtn').addEventListener('click', () => {
    state.conflictResolutions = [];
    runSynthesize();
  });
  $('confirmConflictBtn').addEventListener('click', () => {
    state.conflictResolutions = collectConflictResolutions();
    runSynthesize();
  });

  // Result actions
  $('toggleCompareBtn').addEventListener('click', () => {
    state.compareOpen = !state.compareOpen;
    renderCompareState();
  });
  $('deepDiveBtn').addEventListener('click', runExtraDeepDive);
  $('backToGuideBtn').addEventListener('click', () => {
    if (state.stepHistory.length > 0) {
      setStage('guide');
      renderGuideView();
    } else {
      setStage('start');
    }
  });

  $('styleSegmented').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn || btn.dataset.style === state.style) return;
    state.style = btn.dataset.style;
    runSynthesize();
  });

  $('langSegmented').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn || btn.dataset.lang === state.targetLanguage) return;
    state.targetLanguage = btn.dataset.lang;
    runSynthesize();
  });

  $('finalPromptOutput').addEventListener('input', () => {
    updatePromptStatsAndVars();
    setDirty(true);
  });
  $('resultTitleInput').addEventListener('input', () => setDirty(true));
  $('resultProjectInput').addEventListener('input', () => setDirty(true));
  $('savePromptBtn').addEventListener('click', () => saveCurrentPrompt({ saveAsNew: false }));
  $('saveAsPromptBtn').addEventListener('click', () => saveCurrentPrompt({ saveAsNew: true }));
  $('copyPromptBtn').addEventListener('click', () => copyText($('finalPromptOutput').value));

  $('copyFilledVarsBtn').addEventListener('click', () => {
    let text = $('finalPromptOutput').value;
    $('varsGrid').querySelectorAll('input[data-var-name]').forEach((input) => {
      const val = input.value.trim();
      if (val) {
        const re = new RegExp(`\\{\\{\\s*${input.dataset.varName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\}\\}`, 'g');
        text = text.replace(re, val);
      }
    });
    copyText(text, '已复制填充变量后的提示词');
  });

  $('exportMdBtn').addEventListener('click', () => {
    const text = $('finalPromptOutput').value;
    if (!text) return;
    const rawTitle = $('resultTitleInput').value.trim() || state.result?.title || 'prompt';
    const title = rawTitle.replace(/[\\/:*?"<>|]/g, '_');
    const blob = new Blob([`# ${rawTitle}\n\n${text}\n`], {
      type: 'text/markdown;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title}.md`;
    a.click();
    URL.revokeObjectURL(url);
  });

  $('refineChips').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-chip');
    if (!btn) return;
    applyRefine(btn.dataset.refine);
  });

  $('applyRefineBtn').addEventListener('click', () => {
    const val = $('customRefineInput').value.trim();
    if (!val) return showToast('请先输入微调要求', true);
    applyRefine(val);
  });

  // Provider modal
  $('openProviderBtn').addEventListener('click', openProviderModal);
  $('closeProviderModal').addEventListener('click', closeProviderModal);
  $('rescanProvidersBtn').addEventListener('click', async () => {
    await loadProviders(true);
    showToast('已重新扫描 PATH、Windows 应用安装目录与环境变量');
  });
  $('providerModal').addEventListener('click', (e) => {
    if (e.target === $('providerModal')) closeProviderModal();
  });
  $('addCustomProviderBtn').addEventListener('click', startNewCustomProvider);
  $('quickTemplates').addEventListener('click', (e) => {
    const btn = e.target.closest('.template-card');
    if (!btn) return;
    applyCustomTemplate(btn.dataset.tpl);
  });
  $('provType').addEventListener('change', (e) => toggleProviderTypeFields(e.target.value));
  $('providerForm').addEventListener('submit', (e) => {
    e.preventDefault();
    saveProviderInternal(false);
  });
  $('saveAndUseBtn').addEventListener('click', () => saveProviderInternal(true));
  $('clearApiKeyBtn').addEventListener('click', async () => {
    if (!state.editingProviderId) return;
    const p = state.providers.find((item) => item.id === state.editingProviderId);
    if (!p) return;
    try {
      const data = await api('/api/providers', {
        method: 'POST',
        body: JSON.stringify({
          id: p.id,
          name: p.name,
          type: p.type,
          baseUrl: p.baseUrl,
          model: p.model,
          apiKeyEnv: p.apiKeyEnv,
          requireApiKey: p.requireApiKey,
          clearApiKey: true
        })
      });
      state.providers = data.providers;
      state.activeProviderId = data.activeProviderId;
      renderActiveProviderPill();
      renderOnboardingBanner();
      renderDetectedBar();
      selectProviderForEdit(p.id);
      showToast('已清除本地加密保存的 API Key');
    } catch (err) {
      showToast(err.message, true);
    }
  });
  $('testProviderBtn').addEventListener('click', handleTestProvider);
  $('resetPresetBtn').addEventListener('click', handleResetPreset);
  $('deleteProviderBtn').addEventListener('click', handleDeleteProvider);
  $('copyCliCmdBtn').addEventListener('click', () => copyText($('cliPreviewCmd').textContent, '已复制统一 CLI 命令'));

  // Option Explain mini-chat dialog
  $('closeExplainModal').addEventListener('click', closeExplainModal);
  $('explainModal').addEventListener('click', (e) => {
    if (e.target === $('explainModal')) closeExplainModal();
  });
  $('explainPickOptionBtn').addEventListener('click', () => {
    if (state.explainContext?.onSelect) {
      state.explainContext.onSelect();
      showToast(`已选定：${state.explainContext.option.label}`);
    }
    closeExplainModal();
  });
  $('explainQuickChips').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-chip');
    if (!btn || state.explainBusy) return;
    sendExplainTurn(btn.dataset.q);
  });
  $('explainSendBtn').addEventListener('click', () => {
    const val = $('explainFollowupInput').value.trim();
    if (!val || state.explainBusy) return;
    $('explainFollowupInput').value = '';
    sendExplainTurn(val);
  });
  $('explainFollowupInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const val = $('explainFollowupInput').value.trim();
      if (!val || state.explainBusy) return;
      $('explainFollowupInput').value = '';
      sendExplainTurn(val);
    }
  });

  // Project Management drawer
  $('openHistoryBtn').addEventListener('click', openHistoryDrawer);
  $('closeHistoryDrawer').addEventListener('click', () => $('historyDrawer').classList.add('hidden'));
  $('historyDrawer').addEventListener('click', (e) => {
    if (e.target === $('historyDrawer')) $('historyDrawer').classList.add('hidden');
  });
  $('projectSearchInput').addEventListener('input', (e) => {
    state.projectSearchQuery = e.target.value;
    renderHistoryItems();
  });
}

initTheme();
bindEvents();
loadProviders().catch((err) => showToast(err.message, true));
refreshProjectsDatalist();
