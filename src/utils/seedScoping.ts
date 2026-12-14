import {
  INITIAL_ALLOCATIONS,
  INITIAL_BUILDINGS,
  INITIAL_CUSTOMERS,
  INITIAL_FLOORS,
  INITIAL_KAIZEN_PROJECTS,
  INITIAL_LAYOUT_OBJECTS,
  INITIAL_LAYOUT_VERSIONS,
  INITIAL_PRESENTATIONS,
  INITIAL_SALES_OPPORTUNITIES,
  INITIAL_SITES,
  INITIAL_WAREHOUSES,
} from '../data/seedData';
import {
  Building,
  Customer,
  CustomerAllocation,
  CustomerPresentation,
  Floor,
  KaizenProject,
  LayoutObject,
  LayoutVersion,
  SalesOpportunity,
  Site,
  Warehouse,
} from '../types/warehouse';

export const BOOTSTRAPPED_ADMIN_EMAIL = '08plastik@gmail.com';

export const SEED_ID_SET: ReadonlySet<string> = new Set<string>([
  ...INITIAL_SITES.map((s) => s.id),
  ...INITIAL_WAREHOUSES.map((w) => w.id),
  ...INITIAL_BUILDINGS.map((b) => b.id),
  ...INITIAL_FLOORS.map((f) => f.id),
  ...INITIAL_LAYOUT_OBJECTS.map((o) => o.id),
  ...INITIAL_LAYOUT_VERSIONS.map((v) => v.id),
  ...INITIAL_CUSTOMERS.map((c) => c.id),
  ...INITIAL_ALLOCATIONS.map((a) => a.id),
  ...INITIAL_SALES_OPPORTUNITIES.map((o) => o.id),
  ...INITIAL_KAIZEN_PROJECTS.map((k) => k.id),
  ...INITIAL_PRESENTATIONS.map((p) => p.id),
]);

export function getUserSeedPrefix(uid?: string | null, email?: string | null): string | null {
  if (!uid) return null;
  if (email && email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) return null;
  const cleanUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12);
  return cleanUid ? `u-${cleanUid}` : null;
}

export function scopeSeedId(id: string, prefix: string | null): string {
  if (!prefix || !id || !SEED_ID_SET.has(id)) return id;
  return `${prefix}-${id}`;
}

export function sanitizeFirestoreCode(raw: string, fallback = 'CODE', maxLen = 24): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen);
  return cleaned || fallback;
}

export function scopeSites(items: Site[], prefix: string | null): Site[] {
  return items.map((s) => ({ ...s, id: scopeSeedId(s.id, prefix) }));
}

export function scopeWarehouses(items: Warehouse[], prefix: string | null): Warehouse[] {
  return items.map((w) => ({
    ...w,
    id: scopeSeedId(w.id, prefix),
    siteId: scopeSeedId(w.siteId, prefix),
  }));
}

export function scopeBuildings(items: Building[], prefix: string | null): Building[] {
  return items.map((b) => ({
    ...b,
    id: scopeSeedId(b.id, prefix),
    siteId: scopeSeedId(b.siteId, prefix),
    warehouseId: scopeSeedId(b.warehouseId, prefix),
  }));
}

export function scopeFloors(items: Floor[], prefix: string | null): Floor[] {
  return items.map((f) => ({
    ...f,
    id: scopeSeedId(f.id, prefix),
    siteId: scopeSeedId(f.siteId, prefix),
    warehouseId: scopeSeedId(f.warehouseId, prefix),
    buildingId: scopeSeedId(f.buildingId, prefix),
  }));
}

export function scopeLayoutObjects(items: LayoutObject[], prefix: string | null): LayoutObject[] {
  return items.map((o) => ({
    ...o,
    id: scopeSeedId(o.id, prefix),
    siteId: scopeSeedId(o.siteId, prefix),
    warehouseId: scopeSeedId(o.warehouseId, prefix),
    buildingId: scopeSeedId(o.buildingId, prefix),
    floorId: scopeSeedId(o.floorId, prefix),
    customerId: o.customerId ? scopeSeedId(o.customerId, prefix) : o.customerId,
  }));
}

export function scopeLayoutVersions(items: LayoutVersion[], prefix: string | null): LayoutVersion[] {
  return items.map((v) => ({
    ...v,
    id: scopeSeedId(v.id, prefix),
    siteId: scopeSeedId(v.siteId, prefix),
    warehouseId: scopeSeedId(v.warehouseId, prefix),
    floorId: scopeSeedId(v.floorId, prefix),
    snapshotObjects: Array.isArray(v.snapshotObjects)
      ? scopeLayoutObjects(v.snapshotObjects, prefix)
      : v.snapshotObjects,
  }));
}

export function scopeCustomers(items: Customer[], prefix: string | null): Customer[] {
  return items.map((c) => ({ ...c, id: scopeSeedId(c.id, prefix) }));
}

export function scopeAllocations(items: CustomerAllocation[], prefix: string | null): CustomerAllocation[] {
  return items.map((a) => ({
    ...a,
    id: scopeSeedId(a.id, prefix),
    customerId: scopeSeedId(a.customerId, prefix),
    siteId: scopeSeedId(a.siteId, prefix),
    warehouseId: scopeSeedId(a.warehouseId, prefix),
    buildingId: a.buildingId ? scopeSeedId(a.buildingId, prefix) : a.buildingId,
    floorId: scopeSeedId(a.floorId, prefix),
  }));
}

export function scopeSalesOpportunities(items: SalesOpportunity[], prefix: string | null): SalesOpportunity[] {
  return items.map((o) => ({
    ...o,
    id: scopeSeedId(o.id, prefix),
    customerId: o.customerId ? scopeSeedId(o.customerId, prefix) : o.customerId,
    siteId: scopeSeedId(o.siteId, prefix),
    warehouseId: scopeSeedId(o.warehouseId, prefix),
  }));
}

export function scopeKaizenProjects(items: KaizenProject[], prefix: string | null): KaizenProject[] {
  return items.map((k) => ({
    ...k,
    id: scopeSeedId(k.id, prefix),
    siteId: scopeSeedId(k.siteId, prefix),
    warehouseId: scopeSeedId(k.warehouseId, prefix),
  }));
}

export function scopePresentations(items: CustomerPresentation[], prefix: string | null): CustomerPresentation[] {
  return items.map((p) => ({
    ...p,
    id: scopeSeedId(p.id, prefix),
    customerId: scopeSeedId(p.customerId, prefix),
    siteId: scopeSeedId(p.siteId, prefix),
    warehouseId: scopeSeedId(p.warehouseId, prefix),
    floorId: scopeSeedId(p.floorId, prefix),
    proposedAllocationIds: Array.isArray(p.proposedAllocationIds)
      ? p.proposedAllocationIds.map((aid) => scopeSeedId(aid, prefix))
      : [],
  }));
}

export function toFiniteNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function clampNumber(val: unknown, min: number, max: number, fallback = min): number {
  const n = toFiniteNumber(val, fallback);
  return Math.min(max, Math.max(min, n));
}

export function normalizeRotationDegrees(val: unknown): number {
  const n = toFiniteNumber(val, 0);
  if (n >= -360 && n <= 360) return n;
  const wrapped = ((n % 360) + 360) % 360;
  return wrapped;
}

export function sanitizePlainMap(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  try {
    return JSON.parse(JSON.stringify(raw)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function buildLayoutObjectPayload(obj: LayoutObject): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    siteId: obj.siteId,
    warehouseId: obj.warehouseId,
    buildingId: obj.buildingId,
    floorId: obj.floorId,
    objectType: (obj.objectType || 'custom').slice(0, 64),
    name: (obj.name || '').trim().slice(0, 120) || 'Unnamed Object',
    x: toFiniteNumber(obj.x, 0),
    y: toFiniteNumber(obj.y, 0),
    z: toFiniteNumber(obj.z, 0),
    length: clampNumber(obj.length, 0, 2000, 1),
    width: clampNumber(obj.width, 0, 2000, 1),
    height: clampNumber(obj.height, 0, 100, 1),
    rotation: normalizeRotationDegrees(obj.rotation),
    geometryType: obj.geometryType,
    status: obj.status,
    customerId: (obj.customerId || '').slice(0, 128),
    locked: Boolean(obj.locked),
    visible: obj.visible !== false,
    properties: sanitizePlainMap(obj.properties),
  };
  if (Array.isArray(obj.polygonPoints) && obj.polygonPoints.length > 0) {
    payload.polygonPoints = obj.polygonPoints.slice(0, 100).map(([x, y]) => ({
      x: toFiniteNumber(x, 0),
      y: toFiniteNumber(y, 0),
    }));
  }
  return payload;
}
