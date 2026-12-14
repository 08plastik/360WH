import { scopeSeedId } from './seedScoping';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const STORAGE_PREFIX = 'wh360:deletedDocs:';
export const MAX_DELETED_DOC_KEYS = 500;
const VALID_DOC_KEY_REGEX = /^[a-zA-Z0-9_-]{1,40}\/[a-zA-Z0-9_-]{1,128}$/;

export function makeDocKey(collection: string, id: string): string {
  return `${collection}/${id}`;
}

export function getDeletedStorageKey(scopeKey: string): string {
  const cleanScope = (scopeKey || 'demo').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'demo';
  return `${STORAGE_PREFIX}${cleanScope}`;
}

export function normalizeDeletedDocKeys(
  keys: Iterable<unknown>,
  maxEntries = MAX_DELETED_DOC_KEYS
): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of keys) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 160 || !VALID_DOC_KEY_REGEX.test(trimmed)) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    unique.push(trimmed);
  }
  if (unique.length > maxEntries) {
    return unique.slice(unique.length - maxEntries);
  }
  return unique;
}

export function scopeDeletedDocKey(docKey: string, prefix: string | null): string {
  if (!prefix) return docKey;
  const slashIdx = docKey.indexOf('/');
  if (slashIdx <= 0) return docKey;
  const col = docKey.slice(0, slashIdx);
  const id = docKey.slice(slashIdx + 1);
  return `${col}/${scopeSeedId(id, prefix)}`;
}

export function filterOutDeleted<T extends { id: string }>(
  items: T[],
  collection: string,
  deletedKeys: ReadonlySet<string>
): T[] {
  if (deletedKeys.size === 0) return items;
  return items.filter((item) => !deletedKeys.has(makeDocKey(collection, item.id)));
}

function resolveDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted storage environments
  }
  return null;
}

export function loadDeletedKeysFromStorage(
  scopeKey: string,
  storage: StorageLike | null = resolveDefaultStorage()
): Set<string> {
  if (!storage) return new Set<string>();
  try {
    const raw = storage.getItem(getDeletedStorageKey(scopeKey));
    if (!raw) return new Set<string>();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set<string>();
    return new Set<string>(normalizeDeletedDocKeys(parsed));
  } catch {
    return new Set<string>();
  }
}

export function saveDeletedKeysToStorage(
  scopeKey: string,
  keys: ReadonlySet<string>,
  storage: StorageLike | null = resolveDefaultStorage()
): void {
  if (!storage) return;
  try {
    const normalized = normalizeDeletedDocKeys(keys);
    storage.setItem(getDeletedStorageKey(scopeKey), JSON.stringify(normalized));
  } catch {
    // Ignore storage quota/privacy errors
  }
}
