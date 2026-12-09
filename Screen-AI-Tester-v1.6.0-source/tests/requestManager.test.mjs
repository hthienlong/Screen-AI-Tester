import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { RequestManager } = require('../dist/electron/main/ai/requestManager.js');

function createHarness(overrides = {}) {
  let aiSettings = { provider: 'gemini', model: 'gemini-2.5-flash', timeoutMs: 30_000 };
  let storedKey = overrides.initialKey ?? 'AIzaTestKey1234567890123456';
  const snapshots = [];

  const mockSettingsStore = {
    getAiSettings: () => ({ ...aiSettings }),
    updateAiSettings: (patch) => {
      aiSettings = { ...aiSettings, ...patch };
      return { ...aiSettings };
    },
  };

  const mockSecretStore = {
    hasApiKey: () => Boolean(storedKey),
    getApiKey: () => storedKey || null,
    getMaskedApiKey: () => (storedKey ? 'AIza••••3456' : ''),
    isEncryptionAvailable: () => true,
    didDecryptionFail: () => false,
    setApiKey: (k) => {
      storedKey = k;
      return { ok: true };
    },
    deleteApiKey: () => {
      storedKey = '';
    },
  };

  const fakeCapture = {
    ok: true,
    metadata: {
      id: 'cap-1',
      mode: 'fullscreen',
      displayId: 1,
      displayLabel: 'Màn hình 1',
      scaleFactor: 1.25,
      originalWidth: 1920,
      originalHeight: 1080,
      width: 1920,
      height: 1080,
      format: 'jpeg',
      mimeType: 'image/jpeg',
      sizeBytes: 120_000,
      durationMs: 120,
      timestamp: Date.now(),
    },
    dataUrl: 'data:image/jpeg;base64,AAAA',
    base64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  };

  let lastCapture = fakeCapture;
  const mockCaptureService = {
    captureFullScreen: overrides.captureFullScreen ?? (async () => fakeCapture),
    captureRegion: overrides.captureRegion ?? (async () => fakeCapture),
    getLastCapture: () => lastCapture,
    isSelectionActive: () => false,
    cancelActiveSelection: async () => {},
  };

  const mockProvider = {
    id: 'gemini',
    analyzeImage:
      overrides.analyzeImage ??
      (async () => ({
        ok: true,
        data: {
          success: true,
          question_type: 'multiple_choice',
          question: '1 + 1 = ?',
          answer: 'B',
          answer_content: '2',
          explanation: '1 + 1 = 2',
          confidence: 0.99,
        },
      })),
    testConnection:
      overrides.testConnection ??
      (async (_k, model) => ({
        ok: true,
        model,
        latencyMs: 50,
        message: 'OK',
      })),
    listModels:
      overrides.listModels ??
      (async () => ({
        ok: true,
        models: [{ id: 'gemini-3-flash', label: 'Gemini 3 Flash', description: 'Fast' }],
        recommendedModel: 'gemini-3-flash',
      })),
  };

  const manager = new RequestManager(
    mockSettingsStore,
    mockSecretStore,
    mockCaptureService,
    mockProvider,
    {
      onRequestUpdated: (snap) => snapshots.push(snap),
      onConfigUpdated: () => {},
    }
  );

  return { manager, snapshots, mockSettingsStore, mockSecretStore };
}

test('runs full capture -> AI processing -> success pipeline cleanly', async () => {
  const { manager, snapshots } = createHarness();
  const finalSnap = await manager.runCaptureAndAnalyze('fullscreen');
  assert.equal(finalSnap.state, 'success');
  assert.equal(finalSnap.result.answer, 'B');
  assert.deepEqual(
    snapshots.map((s) => s.state),
    ['capturing', 'processing', 'success']
  );
});

test('enforces single active request and ignores duplicate concurrent triggers', async () => {
  let providerCalls = 0;
  let releaseAi;
  const aiGate = new Promise((r) => {
    releaseAi = r;
  });

  const { manager } = createHarness({
    analyzeImage: async () => {
      providerCalls += 1;
      await aiGate;
      return {
        ok: true,
        data: {
          success: true,
          question_type: 'short_answer',
          question: 'Q',
          answer: 'A',
          answer_content: 'A',
          explanation: 'E',
          confidence: 0.9,
        },
      };
    },
  });

  const firstPromise = manager.runCaptureAndAnalyze('fullscreen');
  // Wait a microtask so manager enters capturing/processing
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(manager.isBusy(), true);

  // Second concurrent trigger must NOT launch a second API call
  const secondSnap = await manager.runCaptureAndAnalyze('fullscreen');
  assert.equal(secondSnap.state, 'processing');

  releaseAi();
  const firstSnap = await firstPromise;
  assert.equal(firstSnap.state, 'success');
  assert.equal(providerCalls, 1);
});

test('cancelling mid-flight aborts signal and ignores late stale AI response', async () => {
  let signalAborted = false;
  let releaseLateResponse;
  const lateGate = new Promise((r) => {
    releaseLateResponse = r;
  });

  const { manager } = createHarness({
    analyzeImage: async ({ signal }) => {
      signal.addEventListener('abort', () => {
        signalAborted = true;
      });
      await lateGate;
      // Simulate provider resolving late AFTER cancel
      return {
        ok: true,
        data: {
          success: true,
          question_type: 'short_answer',
          question: 'Stale',
          answer: 'OLD',
          answer_content: 'OLD',
          explanation: 'Stale',
          confidence: 0.5,
        },
      };
    },
  });

  const runPromise = manager.runCaptureAndAnalyze('fullscreen');
  await new Promise((r) => setTimeout(r, 10));

  const cancelSnap = await manager.cancelActiveRequest();
  assert.equal(signalAborted, true);
  assert.equal(cancelSnap.state, 'cancelled');

  // Now release the late response — state MUST stay 'cancelled', never overwritten!
  releaseLateResponse();
  await runPromise;
  assert.equal(manager.getSnapshot().state, 'cancelled');
  assert.equal(manager.getSnapshot().result, undefined);
});

test('returns NO_API_KEY cleanly when user has not configured an API key', async () => {
  const { manager } = createHarness({ initialKey: '' });
  const snap = await manager.runCaptureAndAnalyze('fullscreen');
  assert.equal(snap.state, 'error');
  assert.equal(snap.error.code, 'NO_API_KEY');
});

test('auto-falls back to live recommended model when testConnection gets MODEL_UNAVAILABLE', async () => {
  const { manager, mockSettingsStore } = createHarness({
    testConnection: async (_k, model) => {
      if (model === 'gemini-2.5-flash') {
        return {
          ok: false,
          model,
          latencyMs: 40,
          message: 'Not found',
          errorCode: 'MODEL_UNAVAILABLE',
        };
      }
      return {
        ok: true,
        model,
        latencyMs: 60,
        message: 'Connected!',
      };
    },
  });

  const res = await manager.testConnection();
  assert.equal(res.ok, true);
  assert.equal(res.model, 'gemini-3-flash');
  assert.equal(mockSettingsStore.getAiSettings().model, 'gemini-3-flash');
});

test('automatically switches to next Flash-Lite backup during real capture when 404 MODEL_UNAVAILABLE occurs', async () => {
  const triedModels = [];
  const { manager } = createHarness({
    analyzeImage: async ({ model }) => {
      triedModels.push(model);
      if (model === 'gemini-3.5-flash-lite') {
        return {
          ok: false,
          error: {
            code: 'MODEL_UNAVAILABLE',
            message: 'Model retired',
            retryable: false,
          },
        };
      }
      return {
        ok: true,
        data: {
          success: true,
          question_type: 'numerical',
          question: 'Dem = ? [D]',
          answer: '3',
          answer_content: 'Dem = 3 (Decimal)',
          explanation: '7Ah XOR 71h = 0Bh -> 3 bits set.',
          confidence: 0.98,
        },
      };
    },
  });

  const snap = await manager.runCaptureAndAnalyze('fullscreen', 'fast');
  assert.equal(snap.state, 'success');
  assert.equal(snap.result.answer, '3');
  assert.equal(snap.model, 'gemini-3.1-flash-lite');
  assert.deepEqual(triedModels, ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
});

test('tries backup Flash-Lite model seamlessly when primary model returns 503 SERVICE_OVERLOADED', async () => {
  const triedModels = [];
  const { manager } = createHarness({
    analyzeImage: async ({ model }) => {
      triedModels.push(model);
      if (model === 'gemini-3.5-flash-lite') {
        return {
          ok: false,
          error: {
            code: 'SERVICE_OVERLOADED',
            message: '503 high demand',
            retryable: true,
          },
        };
      }
      return {
        ok: true,
        data: {
          success: true,
          question_type: 'fill_in_blank',
          question: 'Dem = ?',
          answer: '3',
          answer_content: '3',
          explanation: 'XOR bit count is 3.',
          confidence: 0.96,
        },
      };
    },
  });

  const snap = await manager.runCaptureAndAnalyze('fullscreen', 'fast');
  assert.equal(snap.state, 'success');
  assert.equal(snap.result.answer, '3');
  assert.deepEqual(triedModels, ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
});

test('cascades across models on 429 RPM / 503 and skips cooled-down models on next capture', async () => {
  const triedModels = [];
  const { manager } = createHarness({
    analyzeImage: async ({ model }) => {
      triedModels.push(model);
      if (model === 'gemini-3.8-flash') {
        return {
          ok: false,
          error: { code: 'RATE_LIMIT', message: '429 RPM', retryable: true },
        };
      }
      if (model === 'gemini-3.7-flash') {
        return {
          ok: false,
          error: { code: 'SERVICE_OVERLOADED', message: '503', retryable: true },
        };
      }
      return {
        ok: true,
        data: {
          success: true,
          question_type: 'multiple_choice',
          question: 'Q',
          answer: 'A',
          answer_content: 'Option A',
          explanation: 'Solved via 3rd model.',
          confidence: 0.95,
        },
      };
    },
  });

  // 1st capture (deep): 3.8-flash (429 RPM) -> 3.7-flash (503) -> 3.6-flash (OK!)
  const first = await manager.runCaptureAndAnalyze('fullscreen', 'deep');
  assert.equal(first.state, 'success');
  assert.equal(first.model, 'gemini-3.6-flash');
  assert.deepEqual(triedModels, ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash']);

  // 2nd capture immediately after: BOTH 3.8 & 3.7 are on cooldown -> jumps STRAIGHT to 3.6-flash!
  triedModels.length = 0;
  const second = await manager.runCaptureAndAnalyze('fullscreen', 'deep');
  assert.equal(second.state, 'success');
  assert.deepEqual(triedModels, ['gemini-3.6-flash']);
});

test('respects autoModelFallback = false and does not switch models on 429', async () => {
  const triedModels = [];
  const { manager, mockSettingsStore } = createHarness({
    analyzeImage: async ({ model }) => {
      triedModels.push(model);
      return {
        ok: false,
        error: { code: 'RATE_LIMIT', message: '429', retryable: true },
      };
    },
  });
  mockSettingsStore.updateAiSettings({ autoModelFallback: false });

  const snap = await manager.runCaptureAndAnalyze('fullscreen');
  assert.equal(snap.state, 'error');
  assert.equal(snap.error.code, 'RATE_LIMIT');
  assert.deepEqual(triedModels, ['gemini-2.5-flash']);
});

test('supports unlimited timeout (timeoutMs = 0) for analysis while keeping safe timeout for testConnection', async () => {
  let receivedAnalyzeTimeout = -1;
  let receivedTestTimeout = -1;
  const { manager, mockSettingsStore } = createHarness({
    analyzeImage: async ({ timeoutMs }) => {
      receivedAnalyzeTimeout = timeoutMs;
      return {
        ok: true,
        data: {
          success: true,
          question_type: 'multiple_choice',
          question: 'Slow reasoning question',
          answer: 'B',
          answer_content: 'Answer B',
          explanation: 'Done after long thinking.',
          confidence: 0.99,
        },
      };
    },
    testConnection: async (_k, model, timeoutMs) => {
      receivedTestTimeout = timeoutMs;
      return { ok: true, model, latencyMs: 50, message: 'OK' };
    },
  });

  mockSettingsStore.updateAiSettings({ timeoutMs: 0 });
  const snap = await manager.runCaptureAndAnalyze('fullscreen');
  assert.equal(snap.state, 'success');
  assert.equal(receivedAnalyzeTimeout, 0);

  const testRes = await manager.testConnection();
  assert.equal(testRes.ok, true);
  assert.equal(receivedTestTimeout, 20000);
});

test('testConnection falls back to backup Flash model on 503 SERVICE_OVERLOADED without false error', async () => {
  const testedModels = [];
  const { manager, mockSettingsStore } = createHarness({
    listModels: async () => ({
      ok: true,
      models: [
        { id: 'gemini-2.5-flash', label: 'Flash 2.5', description: 'Primary' },
        { id: 'gemini-2.5-flash-lite', label: 'Flash Lite', description: 'Backup' },
      ],
      recommendedModel: 'gemini-2.5-flash',
    }),
    testConnection: async (_k, model) => {
      testedModels.push(model);
      if (model === 'gemini-2.5-flash') {
        return {
          ok: false,
          model,
          latencyMs: 120,
          message: '503 high demand',
          errorCode: 'SERVICE_OVERLOADED',
        };
      }
      return {
        ok: true,
        model,
        latencyMs: 90,
        message: 'Connected!',
      };
    },
  });

  const res = await manager.testConnection();
  assert.equal(res.ok, true);
  assert.equal(res.model, 'gemini-2.5-flash-lite');
  assert.deepEqual(testedModels, ['gemini-2.5-flash', 'gemini-2.5-flash-lite']);
  // Preserves user's chosen model on temporary 503 (only permanently migrates on 404)
  assert.equal(mockSettingsStore.getAiSettings().model, 'gemini-2.5-flash');
  assert.equal(manager.getConfigStatus().connectionStatus, 'connected');
});

test('testConnection still reports failure on INVALID_API_KEY without falsely succeeding', async () => {
  const { manager } = createHarness({
    testConnection: async (_k, model) => ({
      ok: false,
      model,
      latencyMs: 45,
      message: 'API Key không hợp lệ.',
      errorCode: 'INVALID_API_KEY',
    }),
  });

  const res = await manager.testConnection();
  assert.equal(res.ok, false);
  assert.equal(res.errorCode, 'INVALID_API_KEY');
  assert.equal(manager.getConfigStatus().connectionStatus, 'error');
});

test('switches seamlessly between Gemini and Claude providers with independent saved API keys', async () => {
  let aiSettings = {
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    providerModels: { gemini: 'gemini-2.5-flash', claude: 'claude-sonnet-4-5' },
    timeoutMs: 0,
    autoModelFallback: true,
  };
  const storedKeys = {
    gemini: 'AIzaGeminiKey12345678901234',
    claude: 'sk-ant-api03-ClaudeKey1234567890',
  };
  const calledProviders = [];

  const mockSettingsStore = {
    getAiSettings: () => ({ ...aiSettings, providerModels: { ...aiSettings.providerModels } }),
    updateAiSettings: (patch) => {
      const nextProvider = patch.provider ?? aiSettings.provider;
      const nextModel =
        patch.model ??
        (nextProvider !== aiSettings.provider ? aiSettings.providerModels[nextProvider] : aiSettings.model);
      aiSettings = {
        ...aiSettings,
        ...patch,
        provider: nextProvider,
        model: nextModel,
        providerModels: { ...aiSettings.providerModels, [nextProvider]: nextModel },
      };
      return mockSettingsStore.getAiSettings();
    },
  };

  const mockSecretStore = {
    hasApiKey: (p = 'gemini') => Boolean(storedKeys[p]),
    getApiKey: (p = 'gemini') => storedKeys[p] || null,
    getMaskedApiKey: (p = 'gemini') => (storedKeys[p] ? `${storedKeys[p].slice(0, 4)}••••` : ''),
    isEncryptionAvailable: () => true,
    didDecryptionFail: () => false,
    setApiKey: (k, p = 'gemini') => {
      storedKeys[p] = k;
      return { ok: true };
    },
    deleteApiKey: (p = 'gemini') => {
      storedKeys[p] = '';
    },
  };

  const fakeCapture = {
    ok: true,
    metadata: {
      id: 'cap-multi',
      mode: 'fullscreen',
      displayId: 1,
      displayLabel: 'M1',
      scaleFactor: 1,
      originalWidth: 1920,
      originalHeight: 1080,
      width: 1920,
      height: 1080,
      format: 'jpeg',
      mimeType: 'image/jpeg',
      sizeBytes: 10000,
      durationMs: 50,
      timestamp: Date.now(),
    },
    dataUrl: 'data:image/jpeg;base64,AAAA',
    base64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  };

  const makeProvider = (id, answerLabel) => ({
    id,
    analyzeImage: async ({ model, apiKey }) => {
      calledProviders.push({ id, model, apiKey });
      return {
        ok: true,
        data: {
          success: true,
          question_type: 'multiple_choice',
          question: 'Q',
          answer: answerLabel,
          answer_content: answerLabel,
          explanation: `Solved by ${id}`,
          confidence: 0.99,
        },
      };
    },
    testConnection: async (_k, model) => ({ ok: true, model, latencyMs: 40, message: 'OK' }),
    listModels: async () => ({ ok: true, models: [], recommendedModel: undefined }),
  });

  const manager = new RequestManager(
    mockSettingsStore,
    mockSecretStore,
    {
      captureFullScreen: async () => fakeCapture,
      captureRegion: async () => fakeCapture,
      getLastCapture: () => fakeCapture,
      isSelectionActive: () => false,
      cancelActiveSelection: async () => {},
    },
    {
      gemini: makeProvider('gemini', 'A'),
      claude: makeProvider('claude', 'C'),
    },
    { onRequestUpdated: () => {}, onConfigUpdated: () => {} }
  );

  // 1. Default Gemini call
  const r1 = await manager.runCaptureAndAnalyze('fullscreen');
  assert.equal(r1.state, 'success');
  assert.equal(r1.result.answer, 'A');

  // 2. Switch to Claude -> automatically picks claude-sonnet-4-5 and uses Claude API key!
  const cfg = manager.updateAiSettings({ provider: 'claude' });
  assert.equal(cfg.settings.provider, 'claude');
  assert.equal(cfg.settings.model, 'claude-sonnet-4-5');
  assert.equal(cfg.providerKeyStatus.gemini.hasApiKey, true);
  assert.equal(cfg.providerKeyStatus.claude.hasApiKey, true);

  const r2 = await manager.runCaptureAndAnalyze('fullscreen');
  assert.equal(r2.state, 'success');
  assert.equal(r2.result.answer, 'C');
  assert.equal(calledProviders[1].id, 'claude');
  assert.equal(calledProviders[1].apiKey, 'sk-ant-api03-ClaudeKey1234567890');
});

test('auto-loads full model list on startup refresh and testConnection without overwriting saved model', async () => {
  let listCalls = 0;
  const { manager, mockSettingsStore } = createHarness({
    listModels: async () => {
      listCalls += 1;
      return {
        ok: true,
        models: [
          { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', description: 'Live' },
          { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', description: 'Live' },
        ],
        recommendedModel: 'gemini-2.5-flash',
      };
    },
    testConnection: async (_k, model) => ({
      ok: true,
      model,
      latencyMs: 55,
      message: 'Connected!',
    }),
  });

  // User already selected gemini-3.8-flash previously
  mockSettingsStore.updateAiSettings({ model: 'gemini-3.8-flash' });

  // Calling testConnection immediately loads full live models while keeping gemini-3.8-flash
  const res = await manager.testConnection();
  assert.equal(res.ok, true);
  assert.equal(listCalls, 1);
  assert.equal(manager.getConfigStatus().settings.model, 'gemini-3.8-flash');
  assert.equal(
    manager.getConfigStatus().availableModels.some((m) => m.id === 'gemini-3.8-flash'),
    true
  );
});

test('routes Fast mode (3.5-flash-lite -> 3.1-flash-lite) and falls back on TIMEOUT', async () => {
  const triedModels = [];
  const { manager } = createHarness({
    analyzeImage: async ({ model, analysisMode }) => {
      assert.equal(analysisMode, 'fast');
      triedModels.push(model);
      if (model === 'gemini-3.5-flash-lite') {
        return {
          ok: false,
          error: { code: 'TIMEOUT', message: 'Timed out', retryable: true },
        };
      }
      return {
        ok: true,
        data: {
          success: true,
          question_type: 'multiple_choice',
          question: 'Fast Q',
          answer: 'C',
          answer_content: 'Option C',
          explanation: 'Quick check.',
          confidence: 0.98,
        },
      };
    },
  });

  const snap = await manager.runCaptureAndAnalyze('fullscreen', 'fast');
  assert.equal(snap.state, 'success');
  assert.equal(snap.analysisMode, 'fast');
  assert.equal(snap.model, 'gemini-3.1-flash-lite');
  assert.deepEqual(triedModels, ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
  assert.equal(snap.quotaSummary.used, 1);
  assert.equal(snap.quotaSummary.limit, 500);
  assert.ok(snap.fallbackNotice && snap.fallbackNotice.includes('3.1-flash-lite'));
});

test('routes Deep mode (3.8 -> 3.7 -> 3.6 -> 3.5-lite -> 3.1-lite), excludes 3.5-flash, and skips daily-exhausted models instantly', async () => {
  const triedModels = [];
  const { manager } = createHarness({
    analyzeImage: async ({ model, analysisMode }) => {
      assert.equal(analysisMode, 'deep');
      triedModels.push(model);
      if (model === 'gemini-3.8-flash') {
        return {
          ok: false,
          error: { code: 'QUOTA_EXCEEDED', message: 'RPD exhausted', retryable: true },
        };
      }
      if (model === 'gemini-3.7-flash') {
        return {
          ok: false,
          error: { code: 'SERVICE_OVERLOADED', message: '503', retryable: true },
        };
      }
      return {
        ok: true,
        data: {
          success: true,
          question_type: 'programming',
          question: 'Deep Assembly Q',
          answer: '0Bh',
          answer_content: '0Bh',
          explanation: 'Verified step by step.',
          confidence: 0.99,
        },
      };
    },
  });

  // 1st Deep capture: 3.8 (RPD locked) -> 3.7 (503 cooldown) -> 3.6 (OK!)
  const first = await manager.runCaptureAndAnalyze('fullscreen', 'deep');
  assert.equal(first.state, 'success');
  assert.equal(first.model, 'gemini-3.6-flash');
  assert.deepEqual(triedModels, ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash']);
  assert.equal(triedModels.includes('gemini-3.5-flash'), false);

  // 2nd Deep capture immediately: BOTH 3.8 (exhausted) & 3.7 (cooldown) skipped in 0ms -> starts directly on 3.6!
  triedModels.length = 0;
  const second = await manager.runCaptureAndAnalyze('fullscreen', 'deep');
  assert.equal(second.state, 'success');
  assert.equal(second.model, 'gemini-3.6-flash');
  assert.deepEqual(triedModels, ['gemini-3.6-flash']);
  assert.equal(second.quotaSummary.used, 2);
  assert.equal(second.quotaSummary.limit, 20);
});

test('routes Fast and Deep modes to separate custom models on Claude proxy without hijacking', async () => {
  const analyzedModels = [];
  let aiSettings = {
    provider: 'claude',
    model: 'gemini-4-argon',
    fastModel: 'gemini-3.8-flash',
    deepModel: 'gemini-4-argon',
    claudeBaseUrl: 'https://1gw.gwai.cloud',
    timeoutMs: 0,
    autoModelFallback: true,
  };

  const mockSettingsStore = {
    getAiSettings: () => ({ ...aiSettings }),
    updateAiSettings: (patch) => {
      aiSettings = { ...aiSettings, ...patch };
      return { ...aiSettings };
    },
  };

  const mockSecretStore = {
    hasApiKey: () => true,
    getApiKey: () => 'sk-ant-api03-TestProxyKey123456',
    getMaskedApiKey: () => 'sk-a••••3456',
    isEncryptionAvailable: () => true,
    didDecryptionFail: () => false,
    setApiKey: () => ({ ok: true }),
    deleteApiKey: () => {},
  };

  const fakeCapture = {
    ok: true,
    metadata: {
      id: 'cap-proxy',
      mode: 'fullscreen',
      displayId: 1,
      displayLabel: 'M1',
      scaleFactor: 1,
      originalWidth: 1920,
      originalHeight: 1080,
      width: 1920,
      height: 1080,
      format: 'jpeg',
      mimeType: 'image/jpeg',
      sizeBytes: 10000,
      durationMs: 50,
      timestamp: Date.now(),
    },
    dataUrl: 'data:image/jpeg;base64,AAAA',
    base64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  };

  const claudeProxyProvider = {
    id: 'claude',
    analyzeImage: async ({ model, analysisMode }) => {
      analyzedModels.push({ model, analysisMode });
      return {
        ok: true,
        data: {
          success: true,
          question_type: 'multiple_choice',
          question: 'Q',
          answer: analysisMode === 'fast' ? 'A' : 'D',
          answer_content: 'Ans',
          explanation: 'Done',
          confidence: 0.99,
        },
      };
    },
    testConnection: async (_k, model) => {
      if (model === 'gemini-3.8-flash') {
        return {
          ok: false,
          model,
          latencyMs: 30,
          message: 'Model gemini-3.8-flash not found',
          errorCode: 'MODEL_UNAVAILABLE',
        };
      }
      return { ok: true, model, latencyMs: 40, message: 'OK' };
    },
    listModels: async () => ({
      ok: true,
      models: [
        { id: 'claude-sonnet-4-6', label: 'claude-sonnet-4-6', description: 'Proxy' },
        { id: 'claude-haiku-4-5', label: 'claude-haiku-4-5', description: 'Proxy' },
      ],
      recommendedModel: 'claude-sonnet-4-6',
    }),
  };

  const manager = new RequestManager(
    mockSettingsStore,
    mockSecretStore,
    {
      captureFullScreen: async () => fakeCapture,
      captureRegion: async () => fakeCapture,
      getLastCapture: () => fakeCapture,
      isSelectionActive: () => false,
      cancelActiveSelection: async () => {},
    },
    { claude: claudeProxyProvider },
    { onRequestUpdated: () => {}, onConfigUpdated: () => {} }
  );

  // 1. listAvailableModels MUST NOT overwrite saved custom model with claude-sonnet-4-6
  await manager.listAvailableModels();
  assert.equal(mockSettingsStore.getAiSettings().model, 'gemini-4-argon');
  assert.equal(mockSettingsStore.getAiSettings().fastModel, 'gemini-3.8-flash');

  // 2. strictModel test reports exact failure instead of silently switching to claude-sonnet-4-6
  const strictTest = await manager.testConnection({ model: 'gemini-3.8-flash', strictModel: true });
  assert.equal(strictTest.ok, false);
  assert.equal(strictTest.model, 'gemini-3.8-flash');
  assert.equal(mockSettingsStore.getAiSettings().model, 'gemini-4-argon');

  // 3. Fast mode uses gemini-3.8-flash; Deep mode uses gemini-4-argon
  const fastSnap = await manager.runCaptureAndAnalyze('fullscreen', 'fast');
  assert.equal(fastSnap.state, 'success');
  assert.equal(fastSnap.model, 'gemini-3.8-flash');

  const deepSnap = await manager.runCaptureAndAnalyze('fullscreen', 'deep');
  assert.equal(deepSnap.state, 'success');
  assert.equal(deepSnap.model, 'gemini-4-argon');
  assert.deepEqual(analyzedModels, [
    { model: 'gemini-3.8-flash', analysisMode: 'fast' },
    { model: 'gemini-4-argon', analysisMode: 'deep' },
  ]);
});

test('does not switch away from custom model on MODEL_UNAVAILABLE when autoModelFallback is false', async () => {
  const triedModels = [];
  const { manager, mockSettingsStore } = createHarness({
    analyzeImage: async ({ model }) => {
      triedModels.push(model);
      return {
        ok: false,
        error: { code: 'MODEL_UNAVAILABLE', message: 'Not supported', retryable: false },
      };
    },
  });
  mockSettingsStore.updateAiSettings({
    provider: 'claude',
    model: 'gemini-3.8-flash',
    fastModel: 'gemini-3.8-flash',
    autoModelFallback: false,
  });

  const snap = await manager.runCaptureAndAnalyze('fullscreen', 'fast');
  assert.equal(snap.state, 'error');
  assert.equal(snap.error.code, 'MODEL_UNAVAILABLE');
  assert.deepEqual(triedModels, ['gemini-3.8-flash']);
  assert.equal(mockSettingsStore.getAiSettings().model, 'gemini-3.8-flash');
});
