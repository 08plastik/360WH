import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPinchGestureState,
  computePinchTransform,
  DEFAULT_MIN_ZOOM,
  DEFAULT_MAX_ZOOM,
} from './pinchZoom';

test('pinch-out doubles zoom and keeps world focal point locked under midpoint', () => {
  const rect = { left: 20, top: 60 };
  const initialZoom = 0.8;
  const initialPan = { x: 40, y: 50 };

  const startA = { clientX: 120, clientY: 260 };
  const startB = { clientX: 220, clientY: 260 }; // distance = 100, mid = (170, 260) -> local (150, 200)
  const state = createPinchGestureState(startA, startB, rect, initialZoom, initialPan);

  // Spread fingers to 2x distance around the exact same midpoint (170, 260)
  const nextA = { clientX: 70, clientY: 260 };
  const nextB = { clientX: 270, clientY: 260 }; // distance = 200
  const result = computePinchTransform(state, nextA, nextB, rect);

  assert.equal(result.zoom, 1.6);

  // Verify the world point under local midpoint (150, 200) maps back to local (150, 200)
  const worldBeforeX = (150 - initialPan.x) / initialZoom;
  const worldBeforeY = (200 - initialPan.y) / initialZoom;
  const screenAfterX = result.pan.x + worldBeforeX * result.zoom;
  const screenAfterY = result.pan.y + worldBeforeY * result.zoom;

  assert.ok(Math.abs(screenAfterX - 150) < 0.05);
  assert.ok(Math.abs(screenAfterY - 200) < 0.05);
});

test('pinch-in halves zoom and supports simultaneous two-finger panning', () => {
  const rect = { left: 0, top: 0 };
  const initialZoom = 1.2;
  const initialPan = { x: 100, y: 80 };

  const startA = { clientX: 100, clientY: 200 };
  const startB = { clientX: 300, clientY: 200 }; // distance = 200, mid = (200, 200)
  const state = createPinchGestureState(startA, startB, rect, initialZoom, initialPan);

  // Pinch to half distance AND translate midpoint by (+30, -20) to (230, 180)
  const nextA = { clientX: 180, clientY: 180 };
  const nextB = { clientX: 280, clientY: 180 }; // distance = 100, mid = (230, 180)
  const result = computePinchTransform(state, nextA, nextB, rect);

  assert.equal(result.zoom, 0.6);

  // World point originally under (200, 200) should now sit right under new midpoint (230, 180)
  const worldAnchorX = (200 - initialPan.x) / initialZoom;
  const worldAnchorY = (200 - initialPan.y) / initialZoom;
  const screenAfterX = result.pan.x + worldAnchorX * result.zoom;
  const screenAfterY = result.pan.y + worldAnchorY * result.zoom;

  assert.ok(Math.abs(screenAfterX - 230) < 0.05);
  assert.ok(Math.abs(screenAfterY - 180) < 0.05);
});

test('clamps zoom safely within minZoom and maxZoom without NaN or drift', () => {
  const rect = { left: 10, top: 10 };
  const state = createPinchGestureState(
    { clientX: 100, clientY: 100 },
    { clientX: 200, clientY: 100 },
    rect,
    1.0,
    { x: 0, y: 0 }
  );

  // Extreme pinch-in
  const minRes = computePinchTransform(
    state,
    { clientX: 150, clientY: 100 },
    { clientX: 151, clientY: 100 },
    rect
  );
  assert.equal(minRes.zoom, DEFAULT_MIN_ZOOM);
  assert.ok(Number.isFinite(minRes.pan.x) && Number.isFinite(minRes.pan.y));

  // Extreme pinch-out
  const maxRes = computePinchTransform(
    state,
    { clientX: 0, clientY: 100 },
    { clientX: 2000, clientY: 100 },
    rect
  );
  assert.equal(maxRes.zoom, DEFAULT_MAX_ZOOM);
  assert.ok(Number.isFinite(maxRes.pan.x) && Number.isFinite(maxRes.pan.y));
});

test('handles zero initial finger distance safely without division by zero', () => {
  const rect = { left: 0, top: 0 };
  const state = createPinchGestureState(
    { clientX: 100, clientY: 100 },
    { clientX: 100, clientY: 100 },
    rect,
    0.75,
    { x: 20, y: 30 }
  );

  const res = computePinchTransform(
    state,
    { clientX: 100, clientY: 100 },
    { clientX: 102, clientY: 100 },
    rect
  );
  assert.ok(Number.isFinite(res.zoom) && res.zoom >= DEFAULT_MIN_ZOOM && res.zoom <= DEFAULT_MAX_ZOOM);
  assert.ok(Number.isFinite(res.pan.x) && Number.isFinite(res.pan.y));
});
