import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getProviders,
  setActiveProviderId,
  upsertProvider,
  deleteProvider,
  resetPreset,
  sanitizeProviderForClient,
  listHistory,
  addHistory,
  deleteHistory
} from '../config/store.js';
import { invokeUnifiedCli, testProviderViaCli } from '../cli/client.js';
import {
  startSession,
  nextStep,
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
    res.json({ ok: true, service: 'prompt-forge', timestamp: new Date().toISOString() });
  });

  // --- Provider management ---
  app.get('/api/providers', (_req, res) => {
    try {
      res.json({ ok: true, ...getProviders({ sanitize: true }) });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/providers/detect', (_req, res) => {
    try {
      const data = getProviders({ sanitize: true });
      const readyProviders = data.providers.filter((p) => p.ready);
      const detectedClis = readyProviders.filter((p) => p.type === 'local-cli');
      res.json({
        ok: true,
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

  app.post('/api/session/synthesize', async (req, res) => {
    try {
      const data = await synthesizePrompt(req.body || {});
      const historyItem = addHistory({
        title: data.title,
        requirement: req.body?.requirement || '',
        category: req.body?.category || 'general',
        answers: req.body?.answers || [],
        prompt: data.prompt,
        style: data.style,
        targetLanguage: data.targetLanguage,
        providerName: data.meta?.providerName || ''
      });
      res.json({ ok: true, ...data, historyId: historyItem.id });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/session/refine', async (req, res) => {
    try {
      const data = await refinePrompt(req.body || {});
      res.json({ ok: true, ...data });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  // --- History ---
  app.get('/api/history', (_req, res) => {
    res.json({ ok: true, items: listHistory() });
  });

  app.delete('/api/history/:id', (req, res) => {
    const items = deleteHistory(req.params.id);
    res.json({ ok: true, items });
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const port = Number(process.env.PORT) || 3456;
  const host = process.env.HOST || '127.0.0.1';
  const app = createApp();
  app.listen(port, host, () => {
    console.log(`\n✨ Prompt Forge 已启动: http://${host}:${port}`);
    console.log(`   统一 CLI 入口: node bin/ai-cli.js --help\n`);
  });
}
