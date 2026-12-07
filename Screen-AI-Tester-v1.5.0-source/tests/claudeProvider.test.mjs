import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ClaudeProvider } = require('../dist/electron/main/ai/claudeProvider.js');
const { classifyAiError } = require('../dist/electron/main/ai/aiProvider.js');

test('ClaudeProvider parses structured tool_use answer cleanly', async () => {
  const originalFetch = globalThis.fetch;
  let capturedHeaders = null;
  let capturedBody = null;

  globalThis.fetch = async (_url, init) => {
    capturedHeaders = init.headers;
    capturedBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({
        content: [
          {
            type: 'tool_use',
            name: 'submit_answer',
            input: {
              success: true,
              question_type: 'multiple_choice',
              question: 'Which registers are 32-bit index registers?',
              explanation: 'A/B are 32-bit index registers ESI/EDI; C/E are 16-bit SI/DI.',
              answer: 'A, B, C, E',
              answer_content: 'ESI, EDI, SI, DI',
              confidence: 0.97,
            },
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };

  try {
    const provider = new ClaudeProvider();
    const ac = new AbortController();
    const res = await provider.analyzeImage({
      apiKey: 'sk-ant-api03-FakeUnitTestKey1234567890',
      model: 'claude-sonnet-4-5',
      imageBase64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      mimeType: 'image/jpeg',
      timeoutMs: 0,
      signal: ac.signal,
    });

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.data.answer, 'A, B, C, E');
      assert.equal(res.data.confidence, 0.97);
    }
    assert.equal(capturedHeaders['x-api-key'], 'sk-ant-api03-FakeUnitTestKey1234567890');
    assert.equal(capturedHeaders['anthropic-version'], '2023-06-01');
    assert.equal(capturedBody.model, 'claude-sonnet-4-5');
    assert.equal(capturedBody.tool_choice.name, 'submit_answer');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('ClaudeProvider ranks live Anthropic models preferring Sonnet 4.5 first', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        data: [
          { id: 'claude-3-haiku-20240307', display_name: 'Claude 3 Haiku' },
          { id: 'claude-opus-4-1', display_name: 'Claude Opus 4.1' },
          { id: 'claude-sonnet-4-5', display_name: 'Claude Sonnet 4.5' },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );

  try {
    const provider = new ClaudeProvider();
    const res = await provider.listModels('sk-ant-api03-FakeUnitTestKey1234567890');
    assert.equal(res.ok, true);
    assert.equal(res.recommendedModel, 'claude-sonnet-4-5');
    assert.equal(res.models.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('classifyAiError handles Anthropic 529 overloaded and credit balance errors cleanly', () => {
  const overloaded = classifyAiError(
    { status: 529, message: '{"error":{"type":"overloaded_error","message":"Overloaded"}}' },
    false,
    'Anthropic Claude'
  );
  assert.equal(overloaded.code, 'SERVICE_OVERLOADED');
  assert.equal(overloaded.message.includes('Anthropic Claude'), true);

  const billing = classifyAiError(
    { status: 400, message: '{"error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}' },
    false,
    'Anthropic Claude'
  );
  assert.equal(billing.code, 'QUOTA_EXCEEDED');
});
