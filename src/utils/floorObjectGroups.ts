import { LayoutObject } from '../types/warehouse';

export interface FloorDirectoryItem {
  obj: LayoutObject;
  area: number;
}

export interface FloorObjectGroup<T extends FloorDirectoryItem = FloorDirectoryItem> {
  groupKey: string;
  label: string;
  count: number;
  totalArea: number;
  items: T[];
}

/**
 * Groups floor objects of the same objectType together for compact collapsible display
 * in the 2D Warehouse Viewer directory (e.g., Square Columns, Personnel Doors,
 * Rolling Doors, SPR Racks). Items inside each group are naturally sorted by name.
 */
export function groupFloorObjectsByType<T extends FloorDirectoryItem>(
  items: ReadonlyArray<T>,
  resolveTypeLabel: (objectType: string) => string
): FloorObjectGroup<T>[] {
  const map = new Map<string, FloorObjectGroup<T>>();

  for (const item of items) {
    const key = item.obj.objectType || 'other';
    let group = map.get(key);
    if (!group) {
      group = {
        groupKey: key,
        label: resolveTypeLabel(key),
        count: 0,
        totalArea: 0,
        items: [],
      };
      map.set(key, group);
    }
    group.items.push(item);
    group.count += 1;
    group.totalArea += Number.isFinite(item.area) ? item.area : 0;
  }

  const groups = Array.from(map.values());
  for (const group of groups) {
    group.items.sort((a, b) =>
      a.obj.name.localeCompare(b.obj.name, undefined, { numeric: true, sensitivity: 'base' })
    );
  }

  groups.sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' })
  );

  return groups;
}

export function toggleGroupKey(
  expandedKeys: ReadonlySet<string>,
  groupKey: string
): Set<string> {
  const next = new Set(expandedKeys);
  if (next.has(groupKey)) {
    next.delete(groupKey);
  } else {
    next.add(groupKey);
  }
  return next;
}
