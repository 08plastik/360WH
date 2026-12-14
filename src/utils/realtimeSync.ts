import { BOOTSTRAPPED_ADMIN_EMAIL } from './seedScoping';
import { shouldAcceptSnapshotDoc } from './numericInput';

export interface TeamEmailMember {
  email: string;
  status: string;
  role?: string;
}

export function normalizeEmail(email?: string | null): string {
  return (email || '').trim().toLowerCase();
}

export function isSampleExampleEmail(rawEmail?: string | null): boolean {
  const email = normalizeEmail(rawEmail);
  if (!email) return true;
  return email.endsWith('.example') || email.endsWith('.local');
}

/**
 * Generates a deterministic, Firestore-safe document ID (`^[a-zA-Z0-9_-]{1,128}$`)
 * for a normalized user email so workspaceMembers documents can be upserted idempotently.
 */
export function buildMemberDocId(rawEmail: string): string {
  const email = normalizeEmail(rawEmail);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < email.length; i++) {
    const ch = email.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex = `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
  const slug = email
    .replace(/@.*/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return `mem-${slug || 'user'}-${hex}`;
}

/**
 * Builds the bounded (<= 50) deduplicated list of active internal staff emails
 * attached to shared Firestore documents so all authorized team devices sync in real time.
 * Excludes inactive members and external customer_viewer accounts.
 */
export function buildActiveTeamEmails(
  members: ReadonlyArray<TeamEmailMember>,
  currentUserEmail?: string | null,
  maxEmails = 50
): string[] {
  const set = new Set<string>();
  const admin = normalizeEmail(BOOTSTRAPPED_ADMIN_EMAIL);
  if (admin) set.add(admin);

  const current = normalizeEmail(currentUserEmail);
  if (current && current.includes('@')) {
    const currentMember = members.find((m) => normalizeEmail(m.email) === current);
    if (!currentMember || (currentMember.status === 'active' && currentMember.role !== 'customer_viewer')) {
      set.add(current);
    }
  }

  for (const m of members) {
    if (m.status !== 'active') continue;
    if (m.role === 'customer_viewer') continue;
    const norm = normalizeEmail(m.email);
    if (norm && norm.includes('@') && norm.length <= 254) {
      set.add(norm);
    }
  }

  return Array.from(set).sort().slice(0, Math.max(1, maxEmails));
}

/**
 * Computes a non-destructive deduplicated union of existing document `memberEmails` and
 * current active team emails (capped at `maxEmails`) so partial rosters never strip teammates.
 */
export function mergeMemberEmailLists(
  existing?: ReadonlyArray<unknown>,
  active?: ReadonlyArray<string>,
  maxEmails = 50
): string[] {
  const set = new Set<string>();
  const admin = normalizeEmail(BOOTSTRAPPED_ADMIN_EMAIL);
  if (admin) set.add(admin);

  if (Array.isArray(existing)) {
    for (const raw of existing) {
      const norm = normalizeEmail(typeof raw === 'string' ? raw : String(raw || ''));
      if (norm && norm.includes('@') && norm.length <= 254) {
        set.add(norm);
      }
    }
  }
  if (Array.isArray(active)) {
    for (const raw of active) {
      const norm = normalizeEmail(raw);
      if (norm && norm.includes('@') && norm.length <= 254) {
        set.add(norm);
      }
    }
  }
  return Array.from(set).sort().slice(0, Math.max(1, maxEmails));
}

/**
 * Appends missing normalized active team emails onto an existing raw `memberEmails` array
 * while preserving exact existing strings (including any legacy casing) so Firestore
 * `incoming().memberEmails.hasAll(existing().memberEmails)` collaborator rules always pass.
 */
export function appendMissingMemberEmails(
  existingRaw?: ReadonlyArray<unknown>,
  active?: ReadonlyArray<string>,
  maxEmails = 50
): string[] {
  const result: string[] = [];
  const seenExact = new Set<string>();
  const seenLower = new Set<string>();

  if (Array.isArray(existingRaw)) {
    for (const item of existingRaw) {
      if (typeof item !== 'string') continue;
      if (item.length === 0 || item.length > 254) continue;
      if (!seenExact.has(item)) {
        seenExact.add(item);
        result.push(item);
      }
      const norm = normalizeEmail(item);
      if (norm) seenLower.add(norm);
    }
  }

  const candidates = buildActiveTeamEmails([], undefined, maxEmails);
  const toAdd = Array.isArray(active) ? [...candidates, ...active] : candidates;
  for (const raw of toAdd) {
    if (result.length >= maxEmails) break;
    const norm = normalizeEmail(raw);
    if (!norm || !norm.includes('@') || norm.length > 254) continue;
    if (!seenLower.has(norm)) {
      seenLower.add(norm);
      seenExact.add(norm);
      result.push(norm);
    }
  }

  return result.slice(0, Math.max(1, maxEmails));
}

export interface SnapshotDocChange<T> {
  type: 'added' | 'modified' | 'removed';
  docId: string;
  data?: T;
}

export interface MergeRealtimeSnapshotParams<T extends { id: string }> {
  prev: T[];
  colName: string;
  changes: ReadonlyArray<SnapshotDocChange<T>>;
  deletedDocKeys: ReadonlySet<string>;
  dirtyDocKeys?: ReadonlySet<string>;
  pendingDocCounts: ReadonlyMap<string, number>;
  lastLocalCommitAt: ReadonlyMap<string, number>;
  nowMs?: number;
  cooldownMs?: number;
  transform?: (raw: T, existing?: T) => T;
}

export interface RealtimeMergeResult<T> {
  next: T[];
  changed: boolean;
  removedIds: string[];
  deferredDocIds: string[];
}

/**
 * Pure real-time merger for Firestore onSnapshot docChanges().
 * - Applies remote additions & modifications while protecting locally in-flight edits from echo flicker.
 * - Records `deferredDocIds` whenever a remote update arrived inside the local pending/cooldown window so the caller can re-reconcile once cooldown settles instead of losing remote collaborator edits.
 * - Applies remote deletions immediately across all connected devices so removed records disappear live.
 */
export function mergeRealtimeCollectionSnapshot<T extends { id: string }>({
  prev,
  colName,
  changes,
  deletedDocKeys,
  dirtyDocKeys,
  pendingDocCounts,
  lastLocalCommitAt,
  nowMs = Date.now(),
  cooldownMs = 1500,
  transform,
}: MergeRealtimeSnapshotParams<T>): RealtimeMergeResult<T> {
  if (changes.length === 0) {
    return { next: prev, changed: false, removedIds: [], deferredDocIds: [] };
  }

  const map = new Map<string, T>();
  for (const item of prev) {
    map.set(item.id, item);
  }

  let changed = false;
  const removedIds: string[] = [];
  const deferredSet = new Set<string>();

  for (const ch of changes) {
    const docKey = `${colName}/${ch.docId}`;
    const canAccept = shouldAcceptSnapshotDoc(
      docKey,
      pendingDocCounts,
      lastLocalCommitAt,
      nowMs,
      cooldownMs,
      dirtyDocKeys
    );

    if (ch.type === 'removed') {
      if (!canAccept) {
        deferredSet.add(ch.docId);
        continue;
      }
      if (map.delete(ch.docId)) {
        changed = true;
      }
      removedIds.push(ch.docId);
      continue;
    }

    if (deletedDocKeys.has(docKey)) {
      continue;
    }

    const existing = map.get(ch.docId);
    if (existing && !canAccept) {
      deferredSet.add(ch.docId);
      continue;
    }
    if (!ch.data) continue;

    const normalized = transform ? transform(ch.data, existing) : ch.data;
    map.set(ch.docId, normalized);
    changed = true;
  }

  return {
    next: changed ? Array.from(map.values()) : prev,
    changed,
    removedIds,
    deferredDocIds: Array.from(deferredSet),
  };
}

export interface HydrateOrMergeRealtimeSnapshotParams<T extends { id: string }>
  extends MergeRealtimeSnapshotParams<T> {
  isInitialSnapshot: boolean;
  allSnapshotDocs: ReadonlyArray<{ docId: string; data: T }>;
  replaceEvenIfEmpty?: boolean;
}

/**
 * Authoritatively hydrates a collection on its first Cloud Firestore snapshot (pruning stale seed
 * items that were deleted on another device while preserving locally in-flight pending writes),
 * then delegates all subsequent live snapshots to incremental delta merging.
 */
export function hydrateOrMergeRealtimeSnapshot<T extends { id: string }>(
  params: HydrateOrMergeRealtimeSnapshotParams<T>
): RealtimeMergeResult<T> {
  const {
    isInitialSnapshot,
    allSnapshotDocs,
    replaceEvenIfEmpty = false,
    prev,
    colName,
    deletedDocKeys,
    dirtyDocKeys,
    pendingDocCounts,
    lastLocalCommitAt,
    nowMs = Date.now(),
    cooldownMs = 1500,
    transform,
  } = params;

  if (!isInitialSnapshot) {
    return mergeRealtimeCollectionSnapshot(params);
  }

  if (allSnapshotDocs.length === 0 && !replaceEvenIfEmpty) {
    return { next: prev, changed: false, removedIds: [], deferredDocIds: [] };
  }

  const prevMap = new Map<string, T>();
  for (const item of prev) {
    prevMap.set(item.id, item);
  }

  const nextMap = new Map<string, T>();
  const deferredSet = new Set<string>();
  for (const docItem of allSnapshotDocs) {
    const docKey = `${colName}/${docItem.docId}`;
    if (deletedDocKeys.has(docKey)) continue;
    const existing = prevMap.get(docItem.docId);
    const canAccept = shouldAcceptSnapshotDoc(
      docKey,
      pendingDocCounts,
      lastLocalCommitAt,
      nowMs,
      cooldownMs,
      dirtyDocKeys
    );
    if (existing && !canAccept) {
      nextMap.set(docItem.docId, existing);
      deferredSet.add(docItem.docId);
      continue;
    }
    const normalized = transform ? transform(docItem.data, existing) : docItem.data;
    nextMap.set(docItem.docId, normalized);
  }

  // Keep any locally created items whose Cloud write is still pending in-flight or awaiting retry
  for (const [id, item] of prevMap.entries()) {
    if (nextMap.has(id)) continue;
    const docKey = `${colName}/${id}`;
    if ((pendingDocCounts.get(docKey) ?? 0) > 0 || dirtyDocKeys?.has(docKey)) {
      nextMap.set(id, item);
      deferredSet.add(id);
    }
  }

  const removedIds: string[] = [];
  for (const id of prevMap.keys()) {
    if (!nextMap.has(id)) {
      removedIds.push(id);
    }
  }

  return {
    next: Array.from(nextMap.values()),
    changed: true,
    removedIds,
    deferredDocIds: Array.from(deferredSet),
  };
}
