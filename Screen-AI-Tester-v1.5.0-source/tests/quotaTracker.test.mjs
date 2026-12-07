import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  getPacificDateKey,
  getNextPacificMidnightEpochMs,
} = require('../dist/electron/shared/utils/quotaMath.js');
const {
  QuotaTracker,
  canonicalizeQuotaModelId,
} = require('../dist/electron/main/ai/quotaTracker.js');

test('computes exact America/Los_Angeles midnight across both winter PST (UTC-8) and summer PDT (UTC-7)', () => {
  // Winter PST: 2026-12-06 23:30:00 PST = 2026-12-07T07:30:00Z -> next midnight is 2026-12-07T08:00:00Z
  const winterNow = Date.parse('2026-12-07T07:30:00Z');
  assert.equal(getPacificDateKey(winterNow), '2026-12-06');
  const winterReset = getNextPacificMidnightEpochMs(winterNow);
  assert.equal(new Date(winterReset).toISOString(), '2026-12-07T08:00:00.000Z');
  assert.equal(getPacificDateKey(winterReset), '2026-12-07');

  // Summer PDT: 2026-07-15 23:30:00 PDT = 2026-07-16T06:30:00Z -> next midnight is 2026-07-16T07:00:00Z
  const summerNow = Date.parse('2026-07-16T06:30:00Z');
  assert.equal(getPacificDateKey(summerNow), '2026-07-15');
  const summerReset = getNextPacificMidnightEpochMs(summerNow);
  assert.equal(new Date(summerReset).toISOString(), '2026-07-16T07:00:00.000Z');
  assert.equal(getPacificDateKey(summerReset), '2026-07-16');
});

test('QuotaTracker persists counts to disk, locks daily RPD, handles RPM cooldown, and resets at Pacific midnight', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sat-quota-test-'));
  let fakeNow = Date.parse('2026-12-07T07:50:00Z'); // 23:50 PST on Dec 6

  try {
    const tracker = new QuotaTracker(tmpDir, undefined, () => fakeNow);

    // gemini-3.5-flash canonicalizes to gemini-3.6-flash (shared quota)
    assert.equal(canonicalizeQuotaModelId('gemini-3.5-flash'), 'gemini-3.6-flash');

    // Record 1 success on 3.8-flash and mark 3.7-flash daily exhausted
    tracker.recordSuccess('gemini-3.8-flash');
    assert.deepEqual(tracker.getModelUsage('gemini-3.8-flash'), { used: 1, limit: 20 });
    assert.equal(tracker.getModelState('gemini-3.8-flash'), 'ready');

    tracker.markDailyExhausted('gemini-3.7-flash');
    assert.equal(tracker.getModelState('gemini-3.7-flash'), 'exhausted');
    assert.equal(tracker.isModelAvailable('gemini-3.7-flash'), false);

    // Temporary RPM cooldown on 3.6-flash expires after duration
    tracker.markTemporaryCooldown('gemini-3.6-flash', 30_000, 'RPM');
    assert.equal(tracker.getModelState('gemini-3.6-flash'), 'cooldown');

    // Reload from disk simulating app restart -> counts & locks MUST persist!
    const reloaded = new QuotaTracker(tmpDir, undefined, () => fakeNow);
    assert.deepEqual(reloaded.getModelUsage('gemini-3.8-flash'), { used: 1, limit: 20 });
    assert.equal(reloaded.getModelState('gemini-3.7-flash'), 'exhausted');
    assert.equal(reloaded.getModelState('gemini-3.6-flash'), 'cooldown');

    // Advance 35 seconds -> temporary cooldown clears, daily exhausted stays locked
    fakeNow += 35_000;
    assert.equal(reloaded.getModelState('gemini-3.6-flash'), 'ready');
    assert.equal(reloaded.getModelState('gemini-3.7-flash'), 'exhausted');

    // Cross 00:00 America/Los_Angeles (2026-12-07T08:00:01Z) -> ALL counts & daily locks reset!
    fakeNow = Date.parse('2026-12-07T08:00:01Z');
    assert.deepEqual(reloaded.getModelUsage('gemini-3.8-flash'), { used: 0, limit: 20 });
    assert.deepEqual(reloaded.getModelUsage('gemini-3.7-flash'), { used: 0, limit: 20 });
    assert.equal(reloaded.getModelState('gemini-3.7-flash'), 'ready');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
