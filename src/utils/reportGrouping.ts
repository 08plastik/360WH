import { AreaBreakdownResult, LanguageCode, LayoutObjectType } from '../types/warehouse';

export type ObjectCalculationRow = AreaBreakdownResult['objectCalculations'][number];
export type TraceabilityGroupMode = 'classification' | 'type' | 'flat';

export interface ObjectCalculationGroup {
  key: string;
  label: string;
  items: ObjectCalculationRow[];
  count: number;
  footprintArea: number;
  volumeCbm: number;
  totalPP: number;
  availablePP: number;
  /** Compact summary of distinct types or classifications inside this group */
  subSummary: string;
}

const CLASSIFICATION_PRIORITY: Record<string, number> = {
  Storage: 1,
  'Customer Zone': 2,
  'Customer Internal Storage': 3,
  'Mezzanine Type 1': 4,
  'Mezzanine Type 2': 5,
  'Aisle / MHE Route': 6,
  'Customer Internal Aisle': 7,
  Operational: 8,
  'Customer Internal Operational': 9,
  'Restricted Area': 10,
  'Structural Exclusion': 11,
  Custom: 12,
};

const OBJECT_TYPE_LABELS: Record<string, { en: string; id: string }> = {
  spr_rack: { en: 'SPR Single Rack', id: 'Rak SPR Tunggal' },
  double_rack: { en: 'SPR Double Rack', id: 'Rak SPR Ganda' },
  rack_array: { en: 'Rack Array', id: 'Deretan Rak Array' },
  steel_shelving: { en: 'Steel Shelving', id: 'Rak Shelving Baja' },
  nestainer: { en: 'Nestainer Block', id: 'Blok Nestainer' },
  floor_stacking: { en: 'Floor Stacking', id: 'Floor Stacking' },
  mezzanine_type1: { en: 'Mezzanine (Concrete)', id: 'Mezzanine (Beton)' },
  mezzanine_type2: { en: 'Mezzanine (Steel)', id: 'Mezzanine (Baja)' },
  customer_area: { en: 'Customer Zone', id: 'Zona Pelanggan' },
  ac_room: { en: 'AC Room', id: 'Ruang AC' },
  office: { en: 'Office', id: 'Kantor (Office)' },
  kantin: { en: 'Canteen', id: 'Kantin' },
  toilet: { en: 'Toilet', id: 'Toilet' },
  maintenance: { en: 'Maintenance', id: 'Maintenance' },
  stairs: { en: 'Stairs', id: 'Tangga Akses' },
  forklift_aisle: { en: 'Forklift Aisle', id: 'Lorong Forklift' },
  reach_truck_aisle: { en: 'Reach Truck Aisle', id: 'Lorong Reach Truck' },
  counterbalance_aisle: { en: 'Counterbalance Aisle', id: 'Lorong Counterbalance' },
  hand_pallet_aisle: { en: 'Hand Pallet Aisle', id: 'Lorong Hand Pallet' },
  hand_trolley_aisle: { en: 'Hand Trolley Aisle', id: 'Lorong Hand Trolley' },
  pedestrian_path: { en: 'Pedestrian Path', id: 'Jalur Pejalan Kaki' },
  inbound: { en: 'Inbound Area', id: 'Area Inbound' },
  outbound: { en: 'Outbound Area', id: 'Area Outbound' },
  staging_area: { en: 'Staging Area', id: 'Area Staging' },
  packing_area: { en: 'Packing Area', id: 'Area Packing' },
  loading_area: { en: 'Loading Area', id: 'Area Loading' },
  unloading_area: { en: 'Unloading Area', id: 'Area Unloading' },
  parking: { en: 'Parking', id: 'Area Parkir' },
  fire_equipment: { en: 'Fire Equipment', id: 'Peralatan Kebakaran' },
  restricted_area: { en: 'Restricted Area', id: 'Area Terbatas' },
  column_square: { en: 'Square Column', id: 'Kolom Persegi' },
  column_rect: { en: 'Rect Column', id: 'Kolom Persegi Panjang' },
  column_circle: { en: 'Round Column', id: 'Kolom Bulat' },
  column_polygon: { en: 'Polygon Column', id: 'Kolom Poligon' },
  building_wall: { en: 'Partition Wall', id: 'Dinding Partisi' },
  door: { en: 'Personnel Door', id: 'Pintu Personel' },
  loading_door: { en: 'Loading Dock Door', id: 'Pintu Loading Dock' },
  void_exclusion: { en: 'Permanent Void', id: 'Void Permanen' },
  custom_object: { en: 'Custom Object', id: 'Objek Kustom' },
};

const CLASSIFICATION_LABELS_ID: Record<string, string> = {
  Storage: 'Penyimpanan (Storage)',
  'Customer Zone': 'Zona Pelanggan',
  'Customer Internal Storage': 'Storage Internal Pelanggan',
  'Mezzanine Type 1': 'Mezzanine Tipe 1 (Beton)',
  'Mezzanine Type 2': 'Mezzanine Tipe 2 (Baja)',
  'Aisle / MHE Route': 'Lorong & Jalur MHE',
  'Customer Internal Aisle': 'Lorong Internal Pelanggan',
  Operational: 'Area Operasional',
  'Customer Internal Operational': 'Operasional Internal Pelanggan',
  'Restricted Area': 'Area Terbatas',
  'Structural Exclusion': 'Struktur & Pengurangan Luas',
  Custom: 'Kustom',
};

export function getObjectTypeLabel(type: LayoutObjectType | string, lang: LanguageCode): string {
  const entry = OBJECT_TYPE_LABELS[type];
  if (entry) return entry[lang];
  return type.replace(/_/g, ' ');
}

export function getClassificationLabel(classification: string, lang: LanguageCode): string {
  if (lang === 'id') {
    return CLASSIFICATION_LABELS_ID[classification] || classification;
  }
  return classification;
}

export function filterObjectCalculations(
  rows: ObjectCalculationRow[],
  query: string,
  lang: LanguageCode = 'en'
): ObjectCalculationRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((o) => {
    const typeLabel = getObjectTypeLabel(o.objectType, lang).toLowerCase();
    const classLabel = getClassificationLabel(o.classification, lang).toLowerCase();
    return (
      o.name.toLowerCase().includes(q) ||
      o.objectType.toLowerCase().includes(q) ||
      o.classification.toLowerCase().includes(q) ||
      typeLabel.includes(q) ||
      classLabel.includes(q)
    );
  });
}

export function groupObjectCalculations(
  rows: ObjectCalculationRow[],
  mode: Exclude<TraceabilityGroupMode, 'flat'>,
  lang: LanguageCode = 'en'
): ObjectCalculationGroup[] {
  const map = new Map<string, ObjectCalculationRow[]>();

  for (const row of rows) {
    const key = mode === 'classification' ? row.classification : row.objectType;
    const list = map.get(key);
    if (list) list.push(row);
    else map.set(key, [row]);
  }

  const groups: ObjectCalculationGroup[] = [];
  for (const [key, items] of map.entries()) {
    // Sort items naturally by name (e.g., Column 3-2 before Column 3-11)
    const sortedItems = [...items].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );

    let footprintArea = 0;
    let volumeCbm = 0;
    let totalPP = 0;
    let availablePP = 0;
    const subCount = new Map<string, number>();

    for (const item of sortedItems) {
      footprintArea += item.footprintArea;
      volumeCbm += item.volumeCbm;
      totalPP += item.totalPP;
      availablePP += item.availablePP;

      const subKey =
        mode === 'classification'
          ? getObjectTypeLabel(item.objectType, lang)
          : getClassificationLabel(item.classification, lang);
      subCount.set(subKey, (subCount.get(subKey) || 0) + 1);
    }

    const subSummary = Array.from(subCount.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([name, cnt]) => `${name} (${cnt})`)
      .join(', ');
    const extraCount = subCount.size > 3 ? ` +${subCount.size - 3}` : '';

    groups.push({
      key,
      label:
        mode === 'classification'
          ? getClassificationLabel(key, lang)
          : getObjectTypeLabel(key, lang),
      items: sortedItems,
      count: sortedItems.length,
      footprintArea: Math.round(footprintArea * 100) / 100,
      volumeCbm: Math.round(volumeCbm * 10) / 10,
      totalPP,
      availablePP,
      subSummary: `${subSummary}${extraCount}`,
    });
  }

  if (mode === 'classification') {
    groups.sort((a, b) => {
      const pa = CLASSIFICATION_PRIORITY[a.key] ?? 50;
      const pb = CLASSIFICATION_PRIORITY[b.key] ?? 50;
      if (pa !== pb) return pa - pb;
      return a.label.localeCompare(b.label);
    });
  } else {
    // Type grouping: storage/PP-bearing types first, then by footprint area desc, then count desc
    groups.sort((a, b) => {
      if ((b.totalPP > 0 ? 1 : 0) !== (a.totalPP > 0 ? 1 : 0)) {
        return (b.totalPP > 0 ? 1 : 0) - (a.totalPP > 0 ? 1 : 0);
      }
      if (b.footprintArea !== a.footprintArea) return b.footprintArea - a.footprintArea;
      return b.count - a.count;
    });
  }

  return groups;
}

export function computeTraceabilityTotals(rows: ObjectCalculationRow[]) {
  let footprintArea = 0;
  let volumeCbm = 0;
  let totalPP = 0;
  let availablePP = 0;
  for (const r of rows) {
    footprintArea += r.footprintArea;
    volumeCbm += r.volumeCbm;
    totalPP += r.totalPP;
    availablePP += r.availablePP;
  }
  return {
    count: rows.length,
    footprintArea: Math.round(footprintArea * 100) / 100,
    volumeCbm: Math.round(volumeCbm * 10) / 10,
    totalPP,
    availablePP,
  };
}
