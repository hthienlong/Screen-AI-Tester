import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  computeOverlayBounds,
  clampOverlaySize,
  OVERLAY_MARGIN_PX,
} = require('../dist/electron/shared/utils/overlayMath.js');

const workArea125 = { x: 0, y: 0, width: 1536, height: 824 };

test('computes all four corner presets accurately inside workArea', () => {
  const base = { customX: null, customY: null, width: 380, height: 340 };

  const topRight = computeOverlayBounds({ ...base, position: 'top-right' }, workArea125);
  assert.deepEqual(topRight, {
    x: 1536 - 380 - OVERLAY_MARGIN_PX,
    y: OVERLAY_MARGIN_PX,
    width: 380,
    height: 340,
  });

  const topLeft = computeOverlayBounds({ ...base, position: 'top-left' }, workArea125);
  assert.deepEqual(topLeft, {
    x: OVERLAY_MARGIN_PX,
    y: OVERLAY_MARGIN_PX,
    width: 380,
    height: 340,
  });

  const bottomRight = computeOverlayBounds({ ...base, position: 'bottom-right' }, workArea125);
  assert.deepEqual(bottomRight, {
    x: 1536 - 380 - OVERLAY_MARGIN_PX,
    y: 824 - 340 - OVERLAY_MARGIN_PX,
    width: 380,
    height: 340,
  });

  const bottomLeft = computeOverlayBounds({ ...base, position: 'bottom-left' }, workArea125);
  assert.deepEqual(bottomLeft, {
    x: OVERLAY_MARGIN_PX,
    y: 824 - 340 - OVERLAY_MARGIN_PX,
    width: 380,
    height: 340,
  });
});

test('clamps off-screen custom coordinates back into visible workArea', () => {
  const bounds = computeOverlayBounds(
    { position: 'custom', customX: 9999, customY: -500, width: 380, height: 340 },
    workArea125
  );
  assert.equal(bounds.x, 1536 - 380);
  assert.equal(bounds.y, 0);
});

test('supports secondary monitors with negative X origin', () => {
  const leftMonitor = { x: -1920, y: 0, width: 1920, height: 1040 };
  const topLeft = computeOverlayBounds(
    { position: 'top-left', customX: null, customY: null, width: 380, height: 340 },
    leftMonitor
  );
  assert.equal(topLeft.x, -1920 + OVERLAY_MARGIN_PX);
  assert.equal(topLeft.y, OVERLAY_MARGIN_PX);
});

test('clamps overlay size within min and max bounds', () => {
  assert.deepEqual(clampOverlaySize(100, 900), { width: 180, height: 680 });
});
