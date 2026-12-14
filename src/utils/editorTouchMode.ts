export type EditorTouchTool =
  | 'select'
  | 'pan'
  | 'move'
  | 'draw_rect'
  | 'draw_polygon'
  | 'draw_boundary'
  | 'draw_aisle'
  | 'measure';

export type CanvasTouchAction = 'pan_canvas' | 'pinch_zoom' | 'edit_pointer' | 'ignore';

/**
 * Strictly separates Pan mode (canvas navigation: 1-finger pan + 2-finger pinch zoom)
 * from Select / Edit / Draw modes (object selection, dragging, resizing, vertex editing,
 * marquee selection, drawing, measuring — NEVER panning or zooming the canvas).
 */
export function resolveCanvasTouchAction(
  tool: EditorTouchTool,
  touchCount: number
): CanvasTouchAction {
  if (touchCount <= 0) return 'ignore';

  if (tool === 'pan') {
    return touchCount >= 2 ? 'pinch_zoom' : 'pan_canvas';
  }

  // In Select and all editing/drawing modes, 1 finger edits just like a PC mouse;
  // 2+ fingers are ignored so accidental palm/second-finger touches never pan or zoom.
  return touchCount === 1 ? 'edit_pointer' : 'ignore';
}

/**
 * Returns true if a mouse event fired shortly after a touch event is likely a browser-synthesized
 * compatibility mouse event and should be ignored to prevent double-handling.
 */
export function shouldIgnoreSyntheticMouseAfterTouch(
  nowMs: number,
  lastTouchMs: number,
  thresholdMs = 500
): boolean {
  if (lastTouchMs <= 0) return false;
  return nowMs - lastTouchMs < thresholdMs;
}

/**
 * Only allow seamless transition from 2-finger pinch to 1-finger pan while in Pan mode.
 */
export function shouldCommitTouchTransitionToPan(
  tool: EditorTouchTool,
  remainingTouches: number,
  wasPinching: boolean
): boolean {
  return tool === 'pan' && remainingTouches === 1 && wasPinching;
}
