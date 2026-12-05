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
