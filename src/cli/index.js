import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import {
  getProviders,
  setActiveProviderId,
  upsertProvider,
  deleteProvider,
  sanitizeProviderForClient,
  getSecurityStatus,
  getAppVersion
} from '../config/store.js';
import { getSkillSummary, loadUnifiedSkill } from '../config/skill.js';
import { runProviderCall } from './runner.js';

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(token);
    }
  }
  return { positionals, flags };
}

async function readStdinAll() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function printHelp() {
  console.log(`Prompt Forge v${getAppVersion()} 统一 AI CLI 接口

用法:
  node bin/ai-cli.js call --prompt "你好" [--provider <id>] [--skill-mode <mode>] [--system "..."] [--json] [--raw]
  node bin/ai-cli.js call --stdin                      # 从 stdin 读取 JSON 请求并输出统一 JSON 响应
  node bin/ai-cli.js test [--provider <id>]            # 测试当前或指定 AI 接入是否连通
  node bin/ai-cli.js providers list                    # 查看所有预置和自定义 AI 接入
  node bin/ai-cli.js providers use <id>                # 切换默认 AI 接入
  node bin/ai-cli.js providers add --json '<json>'     # 添加或更新自定义 AI 接入（API Key 自动加密存储）
  node bin/ai-cli.js providers remove <id>             # 删除自定义 AI 接入
  node bin/ai-cli.js skill [info|show]                 # 查看跨模型统一 Skill 规范
  node bin/ai-cli.js security status                   # 查看本地 API Key 加密状态
  node bin/ai-cli.js guide [--provider <id>]           # 在终端启动交互式提示词引导生成
  node bin/ai-cli.js --version                         # 查看当前版本
`);
}

async function handleCall(flags) {
  let payload;
  if (flags.stdin) {
    const raw = await readStdinAll();
    try {
      payload = JSON.parse(raw);
    } catch (err) {
      console.log(JSON.stringify({ ok: false, error: `stdin JSON 解析失败: ${err.message}` }));
      process.exitCode = 1;
      return;
    }
  } else {
    payload = {
      providerId: flags.provider || undefined,
      skillMode: flags['skill-mode'] || undefined,
      system: flags.system || undefined,
      prompt: flags.prompt || '',
      model: flags.model || undefined,
      temperature: flags.temperature !== undefined ? Number(flags.temperature) : undefined,
      expectJson: Boolean(flags.json)
    };
  }

  if (!payload.prompt && (!Array.isArray(payload.messages) || payload.messages.length === 0)) {
    const errObj = { ok: false, error: '缺少 prompt 或 messages 参数' };
    console.log(JSON.stringify(errObj));
    process.exitCode = 1;
    return;
  }

  const result = await runProviderCall(payload);
  if (flags.raw) {
    if (result.ok) {
      console.log(result.content);
    } else {
      console.error(result.error);
      process.exitCode = 1;
    }
    return;
  }

  console.log(JSON.stringify(result));
  if (!result.ok) {
    process.exitCode = 1;
  }
}

async function handleTest(flags) {
  const result = await runProviderCall({
    providerId: flags.provider || undefined,
    system: '你是一个连通性测试助手。',
    prompt: '请只回复：OK',
    temperature: 0,
    expectJson: false
  });
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}

function handleProviders(positionals, flags) {
  const action = positionals[1] || 'list';
  if (action === 'list') {
    const data = getProviders({ sanitize: true });
    if (flags.json) {
      console.log(JSON.stringify(data, null, 2));
      return;
    }
    console.log(`当前默认: ${data.activeProviderId}\n`);
    for (const p of data.providers) {
      const mark = p.id === data.activeProviderId ? '*' : ' ';
      const kind = p.type === 'local-cli' ? `CLI: ${p.command}` : `${p.type} (${p.model})`;
      const status = p.statusText || (p.ready ? '已就绪' : '未就绪');
      console.log(`${mark} [${p.id}] ${p.name} — ${kind} [${status}]`);
    }
    return;
  }

  if (action === 'use') {
    const id = positionals[2];
    if (!id) throw new Error('请指定要切换的 provider id');
    setActiveProviderId(id);
    console.log(`已将默认 AI 接入切换为: ${id}`);
    return;
  }

  if (action === 'add') {
    if (!flags.json) throw new Error('请通过 --json 提供配置对象');
    const obj = JSON.parse(flags.json);
    const saved = upsertProvider(obj);
    console.log(JSON.stringify({ ok: true, provider: sanitizeProviderForClient(saved) }, null, 2));
    return;
  }

  if (action === 'remove') {
    const id = positionals[2];
    if (!id) throw new Error('请指定要删除的自定义 provider id');
    deleteProvider(id);
    console.log(`已删除配置: ${id}`);
    return;
  }

  throw new Error(`未知 providers 子命令: ${action}`);
}

async function handleGuide(flags) {
  const { startSession, nextStep, diagnoseConflicts, synthesizePrompt } = await import('../prompt/engine.js');
  const rl = readline.createInterface({ input, output });
  try {
    console.log('\n=== Prompt Forge 终端提示词引导生成器 ===\n');
    const requirement = (await rl.question('1. 请先输入你的原始需求（可以很笼统）：\n> ')).trim();
    if (!requirement) {
      console.log('未输入需求，已退出。');
      return;
    }

    const depthInput = (await rl.question('2. 选择思考强度 [1=低(2-3步) / 2=中(4-5步，默认) / 3=高(6-7步) / 4=事无巨细(8-10步)] > ')).trim();
    const depthMap = { '1': 'low', '2': 'medium', '3': 'high', '4': 'exhaustive' };
    const depth = depthMap[depthInput] || 'medium';

    const toneInput = (await rl.question('3. 选择选项描述专业度 [1=简单(通俗白话) / 2=普通(默认) / 3=专业(行业术语)] > ')).trim();
    const toneMap = { '1': 'simple', '2': 'normal', '3': 'professional' };
    const optionTone = toneMap[toneInput] || 'normal';

    console.log('\n正在分析需求并规划引导步骤...');
    const started = await startSession({
      requirement,
      category: 'auto',
      depth,
      optionTone,
      providerId: flags.provider
    });

    console.log(`\n任务理解：${started.understanding}`);
    console.log(`预计引导维度：${started.roadmap.map((r) => r.title).join(' -> ')}\n`);

    const answers = [];
    let current = started.step;
    let stepIndex = 0;

    while (current) {
      stepIndex++;
      console.log(`\n--- 第 ${stepIndex} 步：${current.dimension} ---`);
      console.log(`问题：${current.question}`);
      if (current.reason) console.log(`说明：${current.reason}`);
      console.log(`模式：${current.allowMultiple ? '多选（逗号分隔编号）' : '单选（输入编号）'}，也可直接输入自定义内容，输入 s 跳过，输入 g 提前生成\n`);

      current.options.forEach((opt, idx) => {
        console.log(`  ${idx + 1}. ${opt.label}${opt.description ? ` — ${opt.description}` : ''}`);
      });

      const rawAns = (await rl.question('\n你的选择 > ')).trim();
      if (rawAns.toLowerCase() === 'g') {
        break;
      }

      if (rawAns && rawAns.toLowerCase() !== 's') {
        const parts = rawAns.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
        const selected = [];
        const customParts = [];

        for (const part of parts) {
          const num = Number(part);
          if (Number.isInteger(num) && num >= 1 && num <= current.options.length) {
            selected.push(current.options[num - 1].label);
          } else {
            customParts.push(part);
          }
        }

        answers.push({
          dimension: current.dimension,
          question: current.question,
          selected,
          custom: customParts.join('；')
        });
      } else {
        answers.push({
          dimension: current.dimension,
          question: current.question,
          selected: [],
          custom: '',
          skipped: true
        });
      }

      if (answers.length >= started.roadmap.length) {
        break;
      }

      console.log('\n正在根据你的选择生成下一步选项...');
      const nextRes = await nextStep({
        requirement,
        category: started.category,
        depth,
        optionTone,
        understanding: started.understanding,
        roadmap: started.roadmap,
        answers,
        providerId: flags.provider
      });

      if (nextRes.readyToSynthesize || !nextRes.step) {
        break;
      }
      current = nextRes.step;
    }

    console.log('\n正在进行生成前冲突需求诊断...');
    const diag = await diagnoseConflicts({
      requirement,
      category: started.category,
      optionTone,
      understanding: started.understanding,
      answers,
      providerId: flags.provider
    });

    const conflictResolutions = [];
    if (diag.hasConflicts && diag.conflicts.length > 0) {
      console.log(`\n⚠️  ${diag.summary}\n`);
      for (let i = 0; i < diag.conflicts.length; i++) {
        const c = diag.conflicts[i];
        console.log(`--- 冲突 ${i + 1}/${diag.conflicts.length}：${c.title} ---`);
        if (c.between?.length) console.log(`涉及：${c.between.join('  vs  ')}`);
        if (c.explanation) console.log(`说明：${c.explanation}`);
        c.resolutions.forEach((r, idx) => {
          console.log(`  ${idx + 1}. ${r.label}${r.description ? ` — ${r.description}` : ''}`);
        });
        const pick = (await rl.question('\n请选择裁决方案编号（直接回车采用第 1 项，或输入自定义裁决）> ')).trim();
        const num = Number(pick);
        if (!pick) {
          conflictResolutions.push({ title: c.title, between: c.between, chosen: c.resolutions[0].label, custom: '' });
        } else if (Number.isInteger(num) && num >= 1 && num <= c.resolutions.length) {
          conflictResolutions.push({ title: c.title, between: c.between, chosen: c.resolutions[num - 1].label, custom: '' });
        } else {
          conflictResolutions.push({ title: c.title, between: c.between, chosen: '', custom: pick });
        }
      }
    } else {
      console.log(`\n✓ ${diag.summary}`);
    }

    console.log('\n正在为你合成最终提示词...\n');
    const finalRes = await synthesizePrompt({
      requirement,
      category: started.category,
      understanding: started.understanding,
      answers,
      conflictResolutions,
      style: 'structured',
      providerId: flags.provider
    });

    console.log('================ 最终提示词 ================\n');
    console.log(finalRes.prompt);
    console.log('\n===========================================\n');
    if (finalRes.usageTips?.length) {
      console.log('使用建议：');
      finalRes.usageTips.forEach((tip, i) => console.log(`  ${i + 1}. ${tip}`));
    }
  } finally {
    rl.close();
  }
}

export async function runCli(argv = process.argv.slice(2)) {
  const { positionals, flags } = parseArgs(argv);
  const cmd = positionals[0];

  if (flags.version || argv.includes('-v')) {
    console.log(`Prompt Forge v${getAppVersion()}`);
    return;
  }

  if (!cmd || cmd === 'help' || flags.help) {
    printHelp();
    return;
  }

  try {
    if (cmd === 'call') {
      await handleCall(flags);
    } else if (cmd === 'test') {
      await handleTest(flags);
    } else if (cmd === 'providers') {
      handleProviders(positionals, flags);
    } else if (cmd === 'skill') {
      const action = positionals[1] || 'info';
      if (action === 'show') {
        console.log(loadUnifiedSkill().raw);
      } else {
        console.log(JSON.stringify({ ok: true, ...getSkillSummary() }, null, 2));
      }
    } else if (cmd === 'security') {
      // Ensure config is loaded/migrated first
      getProviders();
      console.log(JSON.stringify({ ok: true, version: getAppVersion(), ...getSecurityStatus() }, null, 2));
    } else if (cmd === 'guide') {
      await handleGuide(flags);
    } else {
      console.error(`未知命令: ${cmd}`);
      printHelp();
      process.exitCode = 1;
    }
  } catch (err) {
    console.error(`错误: ${err.message}`);
    process.exitCode = 1;
  }
}
