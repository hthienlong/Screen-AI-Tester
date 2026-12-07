import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  OpenAiCompatibleProvider,
  normalizeOpenAiBaseUrl,
} = require('../dist/electron/main/ai/openAiCompatibleProvider.js');

test('normalizeOpenAiBaseUrl handles bare domains, trailing slashes, and full endpoint URLs cleanly', () => {
  assert.equal(normalizeOpenAiBaseUrl('https://api.seller.vn'), 'https://api.seller.vn/v1');
  assert.equal(normalizeOpenAiBaseUrl('https://api.seller.vn/v1/'), 'https://api.seller.vn/v1');
  assert.equal(
    normalizeOpenAiBaseUrl('https://api.seller.vn/v1/chat/completions'),
    'https://api.seller.vn/v1'
  );
  assert.equal(
    normalizeOpenAiBaseUrl('https://openrouter.ai/api/v1'),
    'https://openrouter.ai/api/v1'
  );
  assert.equal(normalizeOpenAiBaseUrl(''), 'https://api.openai.com/v1');
});

test('OpenAiCompatibleProvider retries without response_format if a proxy rejects json_object', async () => {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  let capturedUrl = '';
  let capturedAuth = '';

  globalThis.fetch = async (url, init) => {
    attempts += 1;
    capturedUrl = String(url);
    capturedAuth = init.headers.Authorization;
    const body = JSON.parse(init.body);

    if (attempts === 1 && body.response_format) {
      return new Response(
        JSON.stringify({ error: { message: 'response_format json_object is unsupported' } }),
        { status: 400 }
      );
    }

    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                success: true,
                question_type: 'multiple_choice',
                question: 'Proxy test question',
                explanation: 'Option B is correct.',
                answer: 'B',
                answer_content: 'Option B',
                confidence: 0.96,
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };

  try {
    const provider = new OpenAiCompatibleProvider();
    const ac = new AbortController();
    const res = await provider.analyzeImage({
      apiKey: 'sk-FakeProxySellerKey1234567890ABCDEF',
      model: 'claude-sonnet-4-5',
      baseUrl: 'https://api.myproxy.example',
      imageBase64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      mimeType: 'image/jpeg',
      timeoutMs: 0,
      signal: ac.signal,
    });

    assert.equal(res.ok, true);
    assert.equal(attempts, 2);
    assert.equal(capturedUrl, 'https://api.myproxy.example/v1/chat/completions');
    assert.equal(capturedAuth, 'Bearer sk-FakeProxySellerKey1234567890ABCDEF');
    if (res.ok) {
      assert.equal(res.data.answer, 'B');
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAiCompatibleProvider fetches and filters chat models from proxy /v1/models', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        data: [
          { id: 'text-embedding-3-small', owned_by: 'openai' },
          { id: 'whisper-1', owned_by: 'openai' },
          { id: 'claude-sonnet-4-5', owned_by: 'anthropic' },
          { id: 'gpt-4o-mini', owned_by: 'openai' },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );

  try {
    const provider = new OpenAiCompatibleProvider();
    const res = await provider.listModels(
      'sk-FakeProxySellerKey1234567890ABCDEF',
      'https://api.myproxy.example'
    );
    assert.equal(res.ok, true);
    assert.equal(res.models.length, 2);
    assert.equal(res.recommendedModel, 'gpt-4o-mini');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
