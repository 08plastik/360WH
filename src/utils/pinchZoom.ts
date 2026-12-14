export interface TouchPoint2D {
  clientX: number;
  clientY: number;
}

export interface ViewportRect {
  left: number;
  top: number;
}

export interface PanOffset {
  x: number;
  y: number;
}

export interface PinchGestureState {
  startDistance: number;
  startZoom: number;
  anchorX: number;
  anchorY: number;
}

export interface PinchTransformResult {
  zoom: number;
  pan: PanOffset;
}

export const DEFAULT_MIN_ZOOM = 0.15;
export const DEFAULT_MAX_ZOOM = 3.5;

export function getTouchDistance(a: TouchPoint2D, b: TouchPoint2D): number {
  return Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
}

export function getTouchMidpoint(a: TouchPoint2D, b: TouchPoint2D): TouchPoint2D {
  return {
    clientX: (a.clientX + b.clientX) / 2,
    clientY: (a.clientY + b.clientY) / 2,
  };
}

/**
 * Captures the initial two-finger pinch anchor in unscaled canvas space so the
 * exact world point between the user's fingers stays locked under the midpoint
 * while zooming and panning simultaneously.
 */
export function createPinchGestureState(
  touchA: TouchPoint2D,
  touchB: TouchPoint2D,
  rect: ViewportRect,
  currentZoom: number,
  currentPan: PanOffset
): PinchGestureState {
  const safeZoom = Math.max(DEFAULT_MIN_ZOOM, currentZoom || 1);
  const startDistance = Math.max(getTouchDistance(touchA, touchB), 1);
  const mid = getTouchMidpoint(touchA, touchB);
  const localMidX = mid.clientX - rect.left;
  const localMidY = mid.clientY - rect.top;

  return {
    startDistance,
    startZoom: safeZoom,
    anchorX: (localMidX - currentPan.x) / safeZoom,
    anchorY: (localMidY - currentPan.y) / safeZoom,
  };
}

/**
 * Computes the next clamped zoom level and focal-point-preserving pan offset
 * for an active two-finger pinch gesture.
 */
export function computePinchTransform(
  state: PinchGestureState,
  touchA: TouchPoint2D,
  touchB: TouchPoint2D,
  rect: ViewportRect,
  minZoom: number = DEFAULT_MIN_ZOOM,
  maxZoom: number = DEFAULT_MAX_ZOOM
): PinchTransformResult {
  const currentDistance = Math.max(getTouchDistance(touchA, touchB), 1);
  const scaleRatio = currentDistance / Math.max(state.startDistance, 1);
  const unclampedZoom = state.startZoom * scaleRatio;
  const clampedZoom = Math.min(maxZoom, Math.max(minZoom, unclampedZoom));
  const nextZoom = Number(clampedZoom.toFixed(3));

  const mid = getTouchMidpoint(touchA, touchB);
  const localMidX = mid.clientX - rect.left;
  const localMidY = mid.clientY - rect.top;

  return {
    zoom: nextZoom,
    pan: {
      x: Number((localMidX - state.anchorX * nextZoom).toFixed(2)),
      y: Number((localMidY - state.anchorY * nextZoom).toFixed(2)),
    },
  };
}
