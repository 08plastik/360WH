import { LayoutSimulation } from '../types/warehouse';
import {
  buildLayoutSimulationFirestorePayload,
  computeSimulationPayloadSignature,
  normalizeLayoutSimulationRecord,
  sortLayoutSimulations,
} from './layoutSimulation';

const STORAGE_PREFIX = 'whspace360_unsynced_sims_v1_';

function getStorageKey(uid: string): string {
  const safe = (uid || 'anon').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${STORAGE_PREFIX}${safe}`;
}

function serializeSimForCache(sim: LayoutSimulation): Record<string, unknown> {
  return {
    ...buildLayoutSimulationFirestorePayload(sim),
    id: sim.id,
    createdAt: sim.createdAt,
    updatedAt: sim.updatedAt,
  };
}

export function loadUnsyncedSimulations(uid: string): Record<string, LayoutSimulation> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(getStorageKey(uid));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, LayoutSimulation> = {};
    for (const [simId, val] of Object.entries(parsed)) {
      if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
      const rec = val as Partial<LayoutSimulation> & { id?: string };
      const id = rec.id || simId;
      out[id] = normalizeLayoutSimulationRecord({ ...rec, id }, (v) =>
        typeof v === 'string' && v ? v : new Date().toISOString()
      );
    }
    return out;
  } catch {
    return {};
  }
}

function writeUnsyncedMap(uid: string, map: Record<string, LayoutSimulation>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const key = getStorageKey(uid);
  const sims = sortLayoutSimulations(Object.values(map));
  if (sims.length === 0) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage restrictions
    }
    return;
  }

  // Keep as many most-recently-updated simulations as fit within browser localStorage quota
  for (let limit = sims.length; limit >= 1; limit -= 1) {
    const compactRecord: Record<string, Record<string, unknown>> = {};
    for (let i = 0; i < limit; i += 1) {
      const s = sims[i];
      compactRecord[s.id] = serializeSimForCache(s);
    }
    try {
      window.localStorage.setItem(key, JSON.stringify(compactRecord));
      return;
    } catch {
      // Retry with fewer entries if storage quota is tight
    }
  }
}

export function saveUnsyncedSimulation(
  uid: string,
  sim: LayoutSimulation,
  baseMap?: Record<string, LayoutSimulation>
): Record<string, LayoutSimulation> {
  const current = baseMap ? { ...baseMap } : loadUnsyncedSimulations(uid);
  const next = { ...current, [sim.id]: sim };
  writeUnsyncedMap(uid, next);
  return next;
}

export function removeUnsyncedSimulation(
  uid: string,
  simId: string,
  baseMap?: Record<string, LayoutSimulation>
): Record<string, LayoutSimulation> {
  const current = baseMap ? { ...baseMap } : loadUnsyncedSimulations(uid);
  if (!(simId in current)) return current;
  const next = { ...current };
  delete next[simId];
  writeUnsyncedMap(uid, next);
  return next;
}

export function clearUnsyncedSimulations(uid: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(getStorageKey(uid));
  } catch {
    // Ignore storage restriction
  }
}

export interface ReconciledSimulationsResult {
  merged: LayoutSimulation[];
  stillUnsynced: Record<string, LayoutSimulation>;
  clearedSimIds: string[];
}

/**
 * Merges Cloud Firestore simulations with any locally cached unpushed simulations:
 * - If Cloud already matches the cached simulation's content signature, the local cache entry is cleared cleanly.
 * - Otherwise, if the cached local simulation is missing from Cloud or carries unpushed edits, it overrides
 *   the stale Cloud snapshot so user edits are NEVER lost until Cloud commits succeed.
 */
export function reconcileCloudAndUnsyncedSimulations(
  cloudSims: ReadonlyArray<LayoutSimulation>,
  unsyncedMap: Record<string, LayoutSimulation>,
  deletedSimIds?: ReadonlySet<string>
): ReconciledSimulationsResult {
  const cloudById = new Map<string, LayoutSimulation>();
  for (const s of cloudSims) {
    cloudById.set(s.id, s);
  }

  const stillUnsynced: Record<string, LayoutSimulation> = {};
  const clearedSimIds: string[] = [];

  for (const [simId, localSim] of Object.entries(unsyncedMap)) {
    if (deletedSimIds?.has(simId)) {
      clearedSimIds.push(simId);
      continue;
    }
    const cloudSim = cloudById.get(simId);
    if (cloudSim) {
      const localSig = computeSimulationPayloadSignature(localSim);
      const cloudSig = computeSimulationPayloadSignature(cloudSim);
      if (localSig === cloudSig) {
        clearedSimIds.push(simId);
        continue;
      }
    }
    stillUnsynced[simId] = localSim;
    cloudById.set(simId, localSim);
  }

  return {
    merged: sortLayoutSimulations(Array.from(cloudById.values())),
    stillUnsynced,
    clearedSimIds,
  };
}

export function formatCloudSyncError(err: unknown, language: 'en' | 'id' = 'en'): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  let innerMsg = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed && typeof parsed.error === 'string') {
      innerMsg = parsed.error;
    }
  } catch {
    // plain text error
  }
  const lower = innerMsg.toLowerCase();

  if (lower.includes('quota exceeded') || lower.includes('resource-exhausted')) {
    return language === 'id'
      ? 'Kuota harian Cloud Firestore tercapai — perubahan tersimpan aman di perangkat ini dan siap di-Sync ulang saat kuota tersedia.'
      : 'Cloud Firestore daily quota exceeded — edits are safely kept locally on this device and ready to retry.';
  }
  if (lower.includes('permission') || lower.includes('insufficient permissions')) {
    return language === 'id'
      ? 'Izin tulis Cloud ditolak. Pastikan akun aktif di tim workspace dan coba Sync Team Access.'
      : 'Cloud write permission denied. Verify active team access and retry.';
  }
  if (lower.includes('timed out') || lower.includes('network') || lower.includes('offline') || lower.includes('unavailable')) {
    return language === 'id'
      ? 'Koneksi ke Cloud terganggu/timeout — perubahan tersimpan lokal dan dapat di-Sync ulang.'
      : 'Cloud connection interrupted or timed out — edits are saved locally and can be synced again.';
  }
  return innerMsg || (language === 'id' ? 'Gagal menyinkronkan ke Cloud.' : 'Failed to sync to Cloud.');
}
