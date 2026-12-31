import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const CLI_ENTRY = path.join(ROOT, 'bin', 'ai-cli.js');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'prompt-forge-test-'));
}

test('Unified CLI lists presets, adds custom local CLI provider, and runs call --stdin', async () => {
  const dataDir = makeTempDir();
  const env = { ...process.env, PROMPT_FORGE_DATA_DIR: dataDir };

  // 1. List presets
  const listRes = await execFileAsync(process.execPath, [CLI_ENTRY, 'providers', 'list', '--json'], { env });
  const listJson = JSON.parse(listRes.stdout);
  assert.ok(listJson.providers.length >= 8, 'should contain built-in presets');
  assert.ok(listJson.providers.some((p) => p.id === 'deepseek'));
  assert.ok(listJson.providers.some((p) => p.id === 'claude-cli'));

  // 2. Add a deterministic mock local-cli provider using Node itself
  const mockScript = path.join(dataDir, 'mock-ai.mjs');
  fs.writeFileSync(
    mockScript,
    `
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const text = Buffer.concat(chunks).toString('utf8');
if (text.includes('请只回复：OK') || text.includes('请只回复两个字母：OK')) {
  console.log('OK');
} else if (text.includes('选项快速解释与追问')) {
  if (text.includes('追问测试')) {
    console.log('<think>internal reasoning should be stripped</think>\\n这是针对你追问的深入解答：HTML5 Canvas 只需单个 HTML 文件即可直接双击浏览器运行。');
  } else {
    console.log('通俗解释：纯前端 HTML5 Canvas 指直接用浏览器画布渲染游戏画面，无需安装 Python 或其他运行环境。');
  }
} else if (text.includes('规划 8 到 10 个极其全面')) {
  const roadmap = Array.from({ length: 8 }, (_, i) => ({
    id: 'dim_' + (i + 1),
    title: '深度维度' + (i + 1),
    goal: '细化第 ' + (i + 1) + ' 项边界'
  }));
  console.log(JSON.stringify({
    category: 'coding',
    understanding: '将以事无巨细的强度展开 8 轮全维度推演。',
    roadmap,
    step: {
      dimension: '深度维度1',
      question: '请先确定核心运行环境？',
      reason: '决定后续架构细节',
      allowMultiple: false,
      options: [{ label: '纯前端 HTML5 Canvas', description: '零依赖', tag: '推荐' }]
    }
  }));
} else if (text.includes('严格按照思考强度要求')) {
  const desc = text.includes('专业（行业术语）')
    ? '基于 Canvas 2D API 实现 60fps 帧循环渲染，无外部运行时依赖'
    : '浏览器打开就能直接玩，不用装任何软件';
  console.log(JSON.stringify({
    category: 'coding',
    understanding: '你想制作一个贪吃蛇小游戏，我们先明确运行平台和核心体验。',
    roadmap: [
      { id: 'dim_1', title: '运行平台', goal: '选择语言或运行环境' },
      { id: 'dim_2', title: '玩法风格', goal: '明确视觉和玩法规则' }
    ],
    step: {
      dimension: '运行平台',
      question: '你希望这个贪吃蛇运行在什么环境中？',
      reason: '不同平台会直接决定技术栈与交互方式',
      allowMultiple: false,
      options: [
        { label: '纯前端 HTML5 Canvas', description: desc, tag: '推荐' },
        { label: 'Python Pygame', description: '适合桌面端学习与扩展', tag: '经典' }
      ]
    }
  }));
} else if (text.includes('接下来要引导的规划维度是')) {
  console.log(JSON.stringify({
    readyToSynthesize: false,
    step: {
      dimension: '玩法风格',
      question: '你偏好哪种视觉与玩法体验？',
      reason: '明确画面与规则细节，避免 AI 做出过于简陋的成品',
      allowMultiple: true,
      options: [
        { label: '霓虹赛博风', description: '深色背景配发光蛇身与粒子特效', tag: '炫酷' },
        { label: '道具与加速机制', description: '加入特殊果实、穿墙或加速模式', tag: '进阶' }
      ]
    }
  }));
} else if (text.includes('冲突与张力诊断')) {
  console.log(JSON.stringify({
    hasConflicts: true,
    summary: '检测到 1 处架构与特效复杂度张力，建议确认优先级。',
    conflicts: [
      {
        id: 'conflict_1',
        title: '单文件轻量实现与复杂粒子特效存在张力',
        severity: 'medium',
        between: ['运行平台：纯前端 HTML5 Canvas', '玩法风格：霓虹赛博风 + 粒子特效'],
        explanation: '过度复杂的粒子与音效系统可能让单文件代码臃肿且难以维护。',
        resolutions: [
          { label: '保持单文件轻量特效', description: '用简洁 Canvas 发光与轻量粒子实现，控制代码在 400 行内', tag: '推荐' },
          { label: '拆分模块追求完整特效', description: '改为多文件模块结构，实现完整特效与音效系统', tag: '进阶' }
        ]
      }
    ]
  }));
} else if (text.includes('为用户合成「最终提示词」')) {
  const hasResolution = text.includes('保持单文件轻量特效');
  console.log(JSON.stringify({
    title: 'HTML5 霓虹风贪吃蛇开发提示词',
    prompt: '# 角色设定\\n你是一位资深前端游戏开发工程师。\\n\\n# 任务目标\\n使用单文件 HTML5 Canvas 实现一款霓虹赛博风格的贪吃蛇游戏。' + (hasResolution ? '\\n\\n# 冲突裁决\\n保持单文件轻量特效，控制代码简洁可维护。' : ''),
    summary: '清晰界定了前端 Canvas 架构、霓虹视觉与进阶玩法约束。',
    highlights: ['HTML5 Canvas 零依赖运行', '霓虹赛博视觉风格', '包含道具与加速机制'],
    usageTips: ['可直接粘贴给任意编程大模型生成完整代码']
  }));
} else if (text.includes('用户的微调要求')) {
  console.log(JSON.stringify({
    prompt: '# 精简提示词\\n请用单文件 HTML5 Canvas 实现霓虹风格贪吃蛇游戏，支持键盘方向键、计分板与暂停功能。',
    changeNote: '已压缩为精简高密度版本'
  }));
} else {
  console.log('ECHO:' + text.slice(0, 40));
}
`,
    'utf8'
  );

  const customProvider = {
    id: 'mock-cli',
    name: 'Mock Local CLI',
    type: 'local-cli',
    command: process.execPath,
    args: [mockScript],
    inputMode: 'stdin',
    setActive: true
  };

  await execFileAsync(
    process.execPath,
    [CLI_ENTRY, 'providers', 'add', '--json', JSON.stringify(customProvider)],
    { env }
  );

  // 3. Test connectivity via CLI `test`
  const testRes = await execFileAsync(process.execPath, [CLI_ENTRY, 'test', '--provider', 'mock-cli'], { env });
  const testJson = JSON.parse(testRes.stdout);
  assert.equal(testJson.ok, true);
  assert.equal(testJson.content, 'OK');

  // 4. Test Express Server end-to-end flow (all AI calls go through unified CLI!)
  process.env.PROMPT_FORGE_DATA_DIR = dataDir;
  const { createApp } = await import('../src/server/app.js');
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    // Start session (medium + professional option tone)
    const startRes = await fetch(`${base}/api/session/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requirement: '帮我写一个贪吃蛇',
        category: 'auto',
        depth: 'medium',
        optionTone: 'professional',
        providerId: 'mock-cli'
      })
    }).then((r) => r.json());
    assert.equal(startRes.ok, true);
    assert.equal(startRes.optionTone, 'professional');
    assert.equal(startRes.step.dimension, '运行平台');
    assert.ok(startRes.step.options[0].description.includes('Canvas 2D API'));
    assert.equal(startRes.roadmap.length, 2);

    // Verify exhaustive thinking depth supports 8-10 planned steps
    const exhaustiveRes = await fetch(`${base}/api/session/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requirement: '帮我写一个贪吃蛇', category: 'coding', depth: 'exhaustive', providerId: 'mock-cli' })
    }).then((r) => r.json());
    assert.equal(exhaustiveRes.ok, true);
    assert.equal(exhaustiveRes.depth, 'exhaustive');
    assert.equal(exhaustiveRes.roadmap.length, 8);

    // Verify option explain initial & follow-up mini-chat
    const explainRes1 = await fetch(`${base}/api/session/explain`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requirement: '帮我写一个贪吃蛇',
        dimension: startRes.step.dimension,
        question: startRes.step.question,
        option: startRes.step.options[0],
        siblingOptions: startRes.step.options,
        answers: [],
        messages: [],
        providerId: 'mock-cli'
      })
    }).then((r) => r.json());
    assert.equal(explainRes1.ok, true);
    assert.ok(explainRes1.reply.includes('通俗解释'));

    const explainRes2 = await fetch(`${base}/api/session/explain`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requirement: '帮我写一个贪吃蛇',
        dimension: startRes.step.dimension,
        question: startRes.step.question,
        option: startRes.step.options[0],
        siblingOptions: startRes.step.options,
        answers: [],
        messages: [
          { role: 'assistant', content: explainRes1.reply },
          { role: 'user', content: '追问测试：需要安装环境吗？' }
        ],
        providerId: 'mock-cli'
      })
    }).then((r) => r.json());
    assert.equal(explainRes2.ok, true);
    assert.ok(explainRes2.reply.includes('深入解答'));
    assert.equal(explainRes2.reply.includes('<think>'), false, 'reasoning tags must be stripped');

    // Verify Unified Skill endpoint & CLI
    const skillApi = await fetch(`${base}/api/skill`).then((r) => r.json());
    assert.equal(skillApi.ok, true);
    assert.equal(skillApi.skill.name, 'prompt-forge-unified');
    assert.equal(skillApi.skill.version, '2.0.0');
    assert.ok(skillApi.skill.modes.includes('plan'));
    assert.ok(skillApi.skill.modes.includes('explain'));
    assert.ok(skillApi.content.includes('禁止空洞「大师人设」'));

    // Next step
    const answers = [
      { dimension: '运行平台', question: startRes.step.question, selected: ['纯前端 HTML5 Canvas'], custom: '' }
    ];
    const nextRes = await fetch(`${base}/api/session/next`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requirement: '帮我写一个贪吃蛇',
        category: startRes.category,
        understanding: startRes.understanding,
        roadmap: startRes.roadmap,
        answers,
        providerId: 'mock-cli'
      })
    }).then((r) => r.json());
    assert.equal(nextRes.ok, true);
    assert.equal(nextRes.step.dimension, '玩法风格');

    answers.push({
      dimension: '玩法风格',
      question: nextRes.step.question,
      selected: ['霓虹赛博风', '道具与加速机制'],
      custom: ''
    });

    // Pre-synthesis conflict diagnosis
    const diagRes = await fetch(`${base}/api/session/diagnose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requirement: '帮我写一个贪吃蛇',
        category: startRes.category,
        understanding: startRes.understanding,
        answers,
        providerId: 'mock-cli'
      })
    }).then((r) => r.json());
    assert.equal(diagRes.ok, true);
    assert.equal(diagRes.hasConflicts, true);
    assert.equal(diagRes.conflicts.length, 1);

    const conflictResolutions = [
      {
        title: diagRes.conflicts[0].title,
        between: diagRes.conflicts[0].between,
        chosen: diagRes.conflicts[0].resolutions[0].label,
        custom: ''
      }
    ];

    // Synthesize final prompt with conflict resolutions
    const synthRes = await fetch(`${base}/api/session/synthesize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requirement: '帮我写一个贪吃蛇',
        category: startRes.category,
        understanding: startRes.understanding,
        answers,
        conflictResolutions,
        style: 'structured',
        targetLanguage: 'zh',
        providerId: 'mock-cli'
      })
    }).then((r) => r.json());
    assert.equal(synthRes.ok, true);
    assert.ok(synthRes.prompt.includes('HTML5 Canvas'));
    assert.ok(synthRes.prompt.includes('保持单文件轻量特效'));
    assert.ok(synthRes.historyId);

    // Refine prompt & save updated version to project management
    const refineRes = await fetch(`${base}/api/session/refine`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currentPrompt: synthRes.prompt,
        instruction: '更简洁一点',
        providerId: 'mock-cli'
      })
    }).then((r) => r.json());
    assert.equal(refineRes.ok, true);
    assert.ok(refineRes.prompt.includes('精简提示词'));

    // Save refined prompt back to project item -> creates revision v2
    const updateRes = await fetch(`${base}/api/history/${encodeURIComponent(synthRes.historyId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '霓虹贪吃蛇精简版',
        project: '游戏开发',
        prompt: refineRes.prompt,
        pinned: true,
        note: refineRes.changeNote
      })
    }).then((r) => r.json());
    assert.equal(updateRes.ok, true);
    assert.equal(updateRes.item.project, '游戏开发');
    assert.equal(updateRes.item.pinned, true);
    assert.equal(updateRes.item.revisions.length, 2);

    // Save-as a brand new entry in another project
    const saveAsRes = await fetch(`${base}/api/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '贪吃蛇副本',
        project: '实验归档',
        prompt: refineRes.prompt
      })
    }).then((r) => r.json());
    assert.equal(saveAsRes.ok, true);

    // Check project list & history persisted
    const histRes = await fetch(`${base}/api/history`).then((r) => r.json());
    assert.equal(histRes.ok, true);
    assert.equal(histRes.items.length, 2);
    assert.equal(histRes.items[0].id, synthRes.historyId, 'pinned item should sort first');
    assert.ok(histRes.projects.some((p) => p.name === '游戏开发' && p.count === 1));
    assert.ok(histRes.projects.some((p) => p.name === '实验归档' && p.count === 1));
  } finally {
    server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('OpenAI-compatible adapter works through Unified CLI against mock HTTP endpoint', async () => {
  const dataDir = makeTempDir();
  const env = { ...process.env, PROMPT_FORGE_DATA_DIR: dataDir };

  const mockServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      assert.equal(req.headers.authorization, 'Bearer test-secret-key');
      const parsed = JSON.parse(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          model: parsed.model,
          choices: [{ message: { content: 'OK' } }]
        })
      );
    });
  });

  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const { port } = mockServer.address();

  try {
    const customApi = {
      id: 'mock-openai',
      name: 'Mock OpenAI API',
      type: 'openai-compat',
      baseUrl: `http://127.0.0.1:${port}/v1`,
      model: 'mock-gpt',
      apiKey: 'test-secret-key'
    };

    await execFileAsync(
      process.execPath,
      [CLI_ENTRY, 'providers', 'add', '--json', JSON.stringify(customApi)],
      { env }
    );

    const testRes = await execFileAsync(
      process.execPath,
      [CLI_ENTRY, 'test', '--provider', 'mock-openai'],
      { env }
    );
    const json = JSON.parse(testRes.stdout);
    assert.equal(json.ok, true);
    assert.equal(json.content, 'OK');
    assert.equal(json.model, 'mock-gpt');

    // Verify API key is encrypted at rest on disk (never plaintext)
    const rawDisk = fs.readFileSync(path.join(dataDir, 'providers.json'), 'utf8');
    assert.equal(rawDisk.includes('test-secret-key'), false, 'plaintext API key must never be stored on disk');
    const diskJson = JSON.parse(rawDisk);
    const savedMock = diskJson.providers.find((p) => p.id === 'mock-openai');
    assert.ok(savedMock.apiKey.startsWith('enc:v1:'), 'stored API key must use enc:v1 AES-256-GCM format');

    // Verify security status & version CLI
    const secRes = await execFileAsync(process.execPath, [CLI_ENTRY, 'security', 'status'], { env });
    const secJson = JSON.parse(secRes.stdout);
    assert.equal(secJson.algorithm, 'AES-256-GCM');
    assert.equal(secJson.plaintextKeyCount, 0);
    assert.ok(secJson.encryptedKeyCount >= 1);
  } finally {
    mockServer.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Auto-migrates legacy plaintext API keys on disk to AES-256-GCM ciphertext', async () => {
  const dataDir = makeTempDir();
  const env = { ...process.env, PROMPT_FORGE_DATA_DIR: dataDir };
  try {
    fs.writeFileSync(
      path.join(dataDir, 'providers.json'),
      JSON.stringify({
        activeProviderId: 'deepseek',
        providers: [
          {
            id: 'deepseek',
            name: 'DeepSeek',
            category: 'api',
            type: 'openai-compat',
            isPreset: true,
            baseUrl: 'https://api.deepseek.com/v1',
            model: 'deepseek-chat',
            apiKey: 'sk-legacy-plaintext-1234567890'
          }
        ]
      }),
      'utf8'
    );

    const secRes = await execFileAsync(process.execPath, [CLI_ENTRY, 'security', 'status'], { env });
    const secJson = JSON.parse(secRes.stdout);
    assert.equal(secJson.plaintextKeyCount, 0);
    assert.ok(secJson.encryptedKeyCount >= 1);

    const rawAfter = fs.readFileSync(path.join(dataDir, 'providers.json'), 'utf8');
    assert.equal(rawAfter.includes('sk-legacy-plaintext-1234567890'), false);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Auto-detects and executes non-PATH CLI inside Windows app install directory', async () => {
  const tempRoot = makeTempDir();
  const dataDir = path.join(tempRoot, 'data');
  const fakeAppRoot = path.join(tempRoot, 'FakePrograms');
  const appBinDir = path.join(fakeAppRoot, 'MyCodexApp', 'resources', 'bin');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(appBinDir, { recursive: true });

  const isWin = process.platform === 'win32';
  const cliName = 'mycodex';
  const cliFile = path.join(appBinDir, isWin ? `${cliName}.cmd` : cliName);
  fs.writeFileSync(
    cliFile,
    isWin ? '@echo off\r\necho OK\r\n' : '#!/usr/bin/env sh\necho OK\n',
    'utf8'
  );
  if (!isWin) fs.chmodSync(cliFile, 0o755);

  const env = {
    ...process.env,
    PROMPT_FORGE_DATA_DIR: dataDir,
    ...(isWin ? { PROMPT_FORGE_WIN_APP_ROOTS: fakeAppRoot } : { PATH: `${appBinDir}:${process.env.PATH}` })
  };

  try {
    const customCli = {
      id: 'non-path-cli',
      name: 'Non-PATH App CLI',
      type: 'local-cli',
      command: cliName,
      args: ['exec', '{{full_prompt}}'],
      inputMode: 'args'
    };

    await execFileAsync(
      process.execPath,
      [CLI_ENTRY, 'providers', 'add', '--json', JSON.stringify(customCli)],
      { env }
    );

    const listRes = await execFileAsync(
      process.execPath,
      [CLI_ENTRY, 'providers', 'list', '--json'],
      { env }
    );
    const listJson = JSON.parse(listRes.stdout);
    const found = listJson.providers.find((p) => p.id === 'non-path-cli');
    assert.equal(found.ready, true);
    assert.equal(found.detectedPath, cliFile);

    const testRes = await execFileAsync(
      process.execPath,
      [CLI_ENTRY, 'test', '--provider', 'non-path-cli'],
      { env }
    );
    const testJson = JSON.parse(testRes.stdout);
    assert.equal(testJson.ok, true);
    assert.equal(testJson.content, 'OK');
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
