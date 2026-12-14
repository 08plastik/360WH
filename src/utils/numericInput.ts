import { LayoutObject } from '../types/warehouse';

/**
 * Round a floating-point value cleanly to avoid IEEE-754 artifacts
 * like 0.30000000000000004 or 12.199999999999999.
 */
export function roundClean(value: number, decimals = 3): number {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, decimals);
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function clampNumber(value: number, min?: number, max?: number): number {
  let result = value;
  if (typeof min === 'number' && Number.isFinite(min)) {
    result = Math.max(min, result);
  }
  if (typeof max === 'number' && Number.isFinite(max)) {
    result = Math.min(max, result);
  }
  return result;
}

/**
 * Format a numeric value cleanly for display inside an input without trailing noise.
 */
export function formatNumericDisplay(value: number, maxDecimals = 3): string {
  if (!Number.isFinite(value)) return '0';
  return String(roundClean(value, maxDecimals));
}

/**
 * Normalize raw text input (supporting both "." and "," decimal separators).
 */
function normalizeRawNumericString(raw: string): string {
  return raw.trim().replace(',', '.');
}

/**
 * Parse a live numeric draft while the user is typing.
 * Returns `null` for incomplete intermediates ("", "-", ".", "-.") or values
 * still outside [min, max] (e.g., typing "0" on the way to "0.5" when min=0.1)
 * so the controlled input never fights or overwrites the user's keystrokes.
 */
export function parseLiveNumericDraft(
  raw: string,
  min?: number,
  max?: number,
  decimals = 3
): number | null {
  const normalized = normalizeRawNumericString(raw);
  if (
    normalized === '' ||
    normalized === '-' ||
    normalized === '+' ||
    normalized === '.' ||
    normalized === '-.' ||
    normalized === '+.'
  ) {
    return null;
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  if (typeof min === 'number' && parsed < min) return null;
  if (typeof max === 'number' && parsed > max) return null;
  return roundClean(parsed, decimals);
}

/**
 * Commit a numeric draft on blur or Enter.
 * Clamps into [min, max], rounds cleanly, and falls back if blank/invalid.
 */
export function commitNumericDraft(
  raw: string,
  fallback: number,
  min?: number,
  max?: number,
  decimals = 3
): number {
  const normalized = normalizeRawNumericString(raw);
  if (normalized === '' || normalized === '-' || normalized === '.' || normalized === '-.') {
    return roundClean(clampNumber(fallback, min, max), decimals);
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) {
    return roundClean(clampNumber(fallback, min, max), decimals);
  }
  return roundClean(clampNumber(parsed, min, max), decimals);
}

/**
 * Step a numeric value up (+1) or down (-1) by `step`, avoiding floating-point drift.
 */
export function stepNumericValue(
  current: number,
  direction: 1 | -1,
  step: number,
  min?: number,
  max?: number,
  decimals = 3
): number {
  const safeCurrent = Number.isFinite(current) ? current : 0;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const next = roundClean(safeCurrent + direction * safeStep, decimals);
  return roundClean(clampNumber(next, min, max), decimals);
}

/**
 * Determine whether an incoming Firestore snapshot document should overwrite local state.
 * Rejects stale snapshot echoes while a document has pending/debounced/in-flight local writes
 * or within a brief post-commit cooldown window.
 */
export function shouldAcceptSnapshotDoc(
  docKey: string,
  pendingCounts: ReadonlyMap<string, number>,
  recentCommitAt: ReadonlyMap<string, number>,
  nowMs: number,
  cooldownMs = 1500,
  dirtyDocKeys?: ReadonlySet<string>
): boolean {
  if (dirtyDocKeys?.has(docKey)) return false;
  const pending = pendingCounts.get(docKey) || 0;
  if (pending > 0) return false;
  const lastCommit = recentCommitAt.get(docKey);
  if (typeof lastCommit === 'number' && nowMs - lastCommit < cooldownMs) {
    return false;
  }
  return true;
}

/**
 * Compute minimal diff between previous and next floor objects so batch edits
 * only persist modified/created objects and delete removed ones instead of
 * rewriting the entire floor sequentially.
 */
export function diffFloorObjects(
  prevFloorObjs: readonly LayoutObject[],
  nextFloorObjs: readonly LayoutObject[]
): { upserted: LayoutObject[]; deletedIds: string[] } {
  const prevById = new Map<string, LayoutObject>();
  for (const obj of prevFloorObjs) {
    prevById.set(obj.id, obj);
  }

  const nextIds = new Set<string>();
  const upserted: LayoutObject[] = [];

  for (const nextObj of nextFloorObjs) {
    nextIds.add(nextObj.id);
    const prevObj = prevById.get(nextObj.id);
    if (!prevObj || prevObj !== nextObj && JSON.stringify(prevObj) !== JSON.stringify(nextObj)) {
      upserted.push(nextObj);
    }
  }

  const deletedIds: string[] = [];
  for (const prevObj of prevFloorObjs) {
    if (!nextIds.has(prevObj.id)) {
      deletedIds.push(prevObj.id);
    }
  }

  return { upserted, deletedIds };
}
