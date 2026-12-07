import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  parseAndValidateAiResponse,
  redactSensitiveText,
  maskApiKey,
} = require('../dist/electron/shared/utils/aiValidation.js');
const { classifyAiError } = require('../dist/electron/main/ai/aiProvider.js');

test('validates well-formed multiple choice JSON response', () => {
  const raw = JSON.stringify({
    success: true,
    question_type: 'multiple_choice',
    question: 'What is the prefix sum of [3, 1, 4]?',
    answer: 'D',
    answer_content: '3, 4, 8',
    explanation: 'Prefix sum calculates cumulative sums from the beginning of the array.',
    confidence: 0.99,
  });

  const res = parseAndValidateAiResponse(raw);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.data.answer, 'D');
    assert.equal(res.data.question_type, 'multiple_choice');
    assert.equal(res.data.confidence, 0.99);
  }
});

test('extracts JSON wrapped in markdown code fences and clamps confidence', () => {
  const raw =
    '```json\n{"success":true,"question_type":"fill_in_blank","question":"Q","answer":"42","answer_content":"42","explanation":"Math","confidence":1.4}\n```';
  const res = parseAndValidateAiResponse(raw);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.data.confidence, 1);
    assert.equal(res.data.answer, '42');
  }
});

test('rejects invalid JSON cleanly without throwing', () => {
  const res = parseAndValidateAiResponse('not valid json at all');
  assert.equal(res.ok, false);
});

test('redacts Google API keys (AIza and AQ prefixes) from logs and masks key for UI', () => {
  const leakedAiza = 'Request failed with key=AIzaSyDummyTestKey1234567890ABCDEFGH';
  assert.equal(redactSensitiveText(leakedAiza).includes('AIzaSy'), false);

  const leakedAq = 'Auth failed for AQ.Ab8RN6DummyKey1234567890ABCDEF';
  assert.equal(redactSensitiveText(leakedAq).includes('AQ.Ab8RN6'), false);

  const leakedClaude = 'Header x-api-key sk-ant-api03-DummySecretKey1234567890ABCDEF failed';
  assert.equal(redactSensitiveText(leakedClaude).includes('sk-ant-api03'), false);

  const leakedProxy = 'Bearer sk-DummyProxyTestKey1234567890ABCDEF unauthorized';
  assert.equal(redactSensitiveText(leakedProxy).includes('sk-DummyProxy'), false);

  assert.equal(maskApiKey('AIzaSyDummyTestKey1234567890ABCD'), 'AIza••••••••ABCD');
  assert.equal(maskApiKey('sk-ant-api03-DummyTestKey1234567890ABCD'), 'sk-a••••••••ABCD');
});

test('classifies Gemini API error codes accurately including 503 high demand JSON payloads', () => {
  assert.equal(classifyAiError({ status: 401, message: 'API_KEY_INVALID' }).code, 'INVALID_API_KEY');
  assert.equal(classifyAiError({ status: 429, message: 'RESOURCE_EXHAUSTED quota' }).code, 'QUOTA_EXCEEDED');
  assert.equal(classifyAiError({ status: 404, message: 'model not found' }).code, 'MODEL_UNAVAILABLE');
  assert.equal(classifyAiError(new Error('fetch failed ENOTFOUND')).code, 'NETWORK_ERROR');
  assert.equal(classifyAiError(new Error('aborted'), true).code, 'TIMEOUT');

  const err503 = classifyAiError(
    new Error(
      '{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}'
    )
  );
  assert.equal(err503.code, 'SERVICE_OVERLOADED');
  assert.equal(err503.retryable, true);
  assert.equal(err503.message.includes('{"error"'), false);
});
