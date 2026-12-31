import express from 'express';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  getProviders,
  setActiveProviderId,
  upsertProvider,
  deleteProvider,
  resetPreset,
  sanitizeProviderForClient,
  listHistory,
  listProjects,
  addHistory,
  updateHistory,
  deleteHistory,
  getSecurityStatus,
  getAppVersion
} from '../config/store.js';
import { clearDetectionCache } from '../config/detect.js';
import { getSkillSummary, loadUnifiedSkill } from '../config/skill.js';
import { invokeUnifiedCli, testProviderViaCli } from '../cli/client.js';
import {
  startSession,
  nextStep,
  diagnoseConflicts,
  explainOption,
  synthesizePrompt,
  refinePrompt
} from '../prompt/engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '..', '..', 'public');

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use(express.static(PUBLIC_DIR));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'prompt-forge',
      version: getAppVersion(),
      security: getSecurityStatus(),
      skill: getSkillSummary(),
      timestamp: new Date().toISOString()
    });
  });

  app.get('/api/skill', (_req, res) => {
    try {
      const skill = loadUnifiedSkill();
      res.json({
        ok: true,
        skill: getSkillSummary(),
        content: skill.raw
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // --- Provider management ---
  app.get('/api/providers', (_req, res) => {
    try {
      res.json({
        ok: true,
        version: getAppVersion(),
        security: getSecurityStatus(),
        ...getProviders({ sanitize: true })
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/providers/detect', (req, res) => {
    try {
      if (req.query?.refresh === '1') {
        clearDetectionCache();
      }
      const data = getProviders({ sanitize: true });
      const readyProviders = data.providers.filter((p) => p.ready);
      const detectedClis = readyProviders.filter((p) => p.type === 'local-cli');
      res.json({
        ok: true,
        version: getAppVersion(),
        security: getSecurityStatus(),
        activeProviderId: data.activeProviderId,
        readyCount: readyProviders.length,
        detectedClis,
        readyProviders,
        providers: data.providers
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.put('/api/providers/active', (req, res) => {
    try {
      const { id } = req.body || {};
      if (!id) return res.status(400).json({ ok: false, error: '缺少 id' });
      setActiveProviderId(id);
      res.json({ ok: true, ...getProviders({ sanitize: true }) });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/providers', (req, res) => {
    try {
      const saved = upsertProvider(req.body || {});
      res.json({
        ok: true,
        provider: sanitizeProviderForClient(saved),
        ...getProviders({ sanitize: true })
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.delete('/api/providers/:id', (req, res) => {
    try {
      deleteProvider(req.params.id);
      res.json({ ok: true, ...getProviders({ sanitize: true }) });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/providers/:id/reset', (req, res) => {
    try {
      resetPreset(req.params.id);
      res.json({ ok: true, ...getProviders({ sanitize: true }) });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/providers/:id/test', async (req, res) => {
    try {
      const result = await testProviderViaCli(req.params.id);
      res.json({ ok: true, result });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  // --- Direct Unified CLI call endpoint ---
  app.post('/api/cli/call', async (req, res) => {
    try {
      const result = await invokeUnifiedCli(req.body || {});
      res.json({ ok: true, result });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  // --- Guided Prompt Refinement Workflow ---
  app.post('/api/session/start', async (req, res) => {
    try {
      const data = await startSession(req.body || {});
      res.json({ ok: true, ...data });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/session/next', async (req, res) => {
    try {
      const data = await nextStep(req.body || {});
      res.json({ ok: true, ...data });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/session/diagnose', async (req, res) => {
    try {
      const data = await diagnoseConflicts(req.body || {});
      res.json({ ok: true, ...data });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/session/explain', async (req, res) => {
    try {
      const data = await explainOption(req.body || {});
      res.json({ ok: true, ...data });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/session/synthesize', async (req, res) => {
    try {
      const data = await synthesizePrompt(req.body || {});
      let historyItem;
      if (req.body?.historyId) {
        try {
          const styleNote = `切换输出：${data.style} / ${data.targetLanguage}`;
          const updated = updateHistory(req.body.historyId, {
            prompt: data.prompt,
            style: data.style,
            targetLanguage: data.targetLanguage,
            summary: data.summary || '',
            note: styleNote
          });
          historyItem = updated.item;
        } catch {
          historyItem = null;
        }
      }
      if (!historyItem) {
        historyItem = addHistory({
          project: req.body?.project || '默认项目',
          title: data.title,
          requirement: req.body?.requirement || '',
          category: req.body?.category || 'general',
          understanding: req.body?.understanding || '',
          answers: req.body?.answers || [],
          prompt: data.prompt,
          summary: data.summary || '',
          highlights: data.highlights || [],
          usageTips: data.usageTips || [],
          style: data.style,
          targetLanguage: data.targetLanguage,
          providerName: data.meta?.providerName || ''
        });
      }
      res.json({ ok: true, ...data, historyId: historyItem.id, historyItem });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/session/refine', async (req, res) => {
    try {
      const data = await refinePrompt(req.body || {});
      let savedItem = null;
      if (req.body?.autoSave && req.body?.historyId) {
        try {
          const updated = updateHistory(req.body.historyId, {
            prompt: data.prompt,
            note: data.changeNote || req.body?.instruction || '微调保存'
          });
          savedItem = updated.item;
        } catch {
          // ignore if history item was deleted
        }
      }
      res.json({ ok: true, ...data, historyItem: savedItem });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  // --- Project & Prompt History Management ---
  app.get('/api/history', (_req, res) => {
    res.json({ ok: true, items: listHistory(), projects: listProjects() });
  });

  app.post('/api/history', (req, res) => {
    try {
      const item = addHistory(req.body || {});
      res.json({ ok: true, item, items: listHistory(), projects: listProjects() });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.put('/api/history/:id', (req, res) => {
    try {
      const { item, items } = updateHistory(req.params.id, req.body || {});
      res.json({ ok: true, item, items, projects: listProjects() });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.delete('/api/history/:id', (req, res) => {
    const items = deleteHistory(req.params.id);
    res.json({ ok: true, items, projects: listProjects() });
  });

  // Clean JSON 404 for unknown API routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: '未找到对应的 API 接口' });
  });

  // Clean JSON error handler (e.g. invalid JSON request body)
  app.use((err, _req, res, _next) => {
    const status = err.status || 400;
    res.status(status).json({ ok: false, error: err.message || '请求处理失败' });
  });

  return app;
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    // non-fatal if browser cannot be opened automatically
  }
}

function listenWithFallback(app, startPort, host, maxRetries = 10) {
  return new Promise((resolve, reject) => {
    let attempt = 0;
    const tryListen = (port) => {
      const server = app.listen(port, host, () => resolve({ server, port }));
      server.on('error', (err) => {
        if (err.code === 'EADDRINUSE' && attempt < maxRetries) {
          attempt++;
          tryListen(port + 1);
        } else {
          reject(err);
        }
      });
    };
    tryListen(startPort);
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const initialPort = Number(process.env.PORT) || 3456;
  const host = process.env.HOST || '127.0.0.1';
  const shouldOpen = process.argv.includes('--open') || process.env.OPEN_BROWSER === '1';
  const app = createApp();

  listenWithFallback(app, initialPort, host)
    .then(({ port }) => {
      const url = `http://${host}:${port}`;
      console.log(`\nPrompt Forge v${getAppVersion()} 已启动: ${url}`);
      console.log(`统一 CLI 入口: node bin/ai-cli.js --help`);
      console.log(`API Key 存储: AES-256-GCM 本地加密`);
      console.log(`按 Ctrl+C 停止服务\n`);
      if (shouldOpen) {
        openBrowser(url);
      }
    })
    .catch((err) => {
      console.error(`启动失败: ${err.message}`);
      process.exit(1);
    });
}
