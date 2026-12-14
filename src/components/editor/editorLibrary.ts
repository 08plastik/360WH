import { LanguageCode, LayoutObject, LayoutObjectType, MheType, ObjectStatus } from '../../types/warehouse';

export interface LibraryTemplate {
  type: LayoutObjectType;
  label: string;
  labelId: string;
  category: string;
  length: number;
  width: number;
  height: number;
  status: ObjectStatus;
  geometryType?: LayoutObject['geometryType'];
  /**
   * When true, the template remains registered in OBJECT_LIBRARY_BY_TYPE for backward
   * compatibility with saved layouts, while consolidated into a single parent item in the
   * sidebar palette (e.g. Mezzanine Type 2 -> Mezzanine; specific MHE aisles -> MHE Aisle).
   */
  libraryHidden?: boolean;
}

export const CATEGORY_LABELS_ID: Record<string, string> = {
  Structure: 'Struktur Bangunan',
  Storage: 'Penyimpanan (Storage)',
  'Mezzanine & Rooms': 'Mezzanine & Ruangan',
  'Aisles & MHE': 'Lorong & MHE',
  'Operations & Zones': 'Operasional & Zona',
};

export const OBJECT_LIBRARY: LibraryTemplate[] = [
  // Structure
  { type: 'column_square', label: 'Square Column', labelId: 'Kolom Persegi', category: 'Structure', length: 0.7, width: 0.7, height: 12, status: 'blocked' },
  { type: 'column_rect', label: 'Rect Column', labelId: 'Kolom Persegi Panjang', category: 'Structure', length: 1.0, width: 0.6, height: 12, status: 'blocked' },
  { type: 'column_circle', label: 'Circular Column', labelId: 'Kolom Bulat', category: 'Structure', length: 0.8, width: 0.8, height: 12, status: 'blocked', geometryType: 'circle' },
  { type: 'building_wall', label: 'Partition Wall', labelId: 'Dinding Partisi', category: 'Structure', length: 12, width: 0.3, height: 6, status: 'blocked' },
  { type: 'door', label: 'Personnel Door', labelId: 'Pintu Personel', category: 'Structure', length: 1.5, width: 0.4, height: 2.4, status: 'operational' },
  { type: 'loading_door', label: 'Loading Dock Door', labelId: 'Pintu Loading Dock', category: 'Structure', length: 3.5, width: 0.6, height: 3.8, status: 'operational' },
  { type: 'void_exclusion', label: 'Permanent Void', labelId: 'Void Permanen', category: 'Structure', length: 4, width: 4, height: 12, status: 'blocked' },

  // Storage
  { type: 'spr_rack', label: 'SPR Single Rack', labelId: 'Rak SPR Tunggal', category: 'Storage', length: 13.5, width: 1.2, height: 8.5, status: 'available' },
  { type: 'double_rack', label: 'SPR Double Rack', labelId: 'Rak SPR Ganda', category: 'Storage', length: 13.5, width: 2.4, height: 8.5, status: 'available' },
  { type: 'rack_array', label: 'Rack Array Row', labelId: 'Deretan Rak Array', category: 'Storage', length: 27, width: 2.4, height: 8.5, status: 'available' },
  { type: 'steel_shelving', label: 'Steel Shelving', labelId: 'Rak Shelving Baja', category: 'Storage', length: 8, width: 1.2, height: 2.5, status: 'available' },
  { type: 'nestainer', label: 'Nestainer Block', labelId: 'Blok Nestainer', category: 'Storage', length: 10, width: 6, height: 4.2, status: 'available' },
  { type: 'floor_stacking', label: 'Floor Stacking', labelId: 'Floor Stacking', category: 'Storage', length: 12, width: 8, height: 4.5, status: 'available' },

  // Mezzanine & Rooms (Unified Mezzanine in palette; Type 1 / Type 2 configurable in Properties)
  { type: 'mezzanine_type1', label: 'Mezzanine', labelId: 'Mezzanine', category: 'Mezzanine & Rooms', length: 16, width: 10, height: 3.2, status: 'available' },
  { type: 'mezzanine_type2', label: 'Mezzanine (Steel Frame)', labelId: 'Mezzanine (Rangka Baja)', category: 'Mezzanine & Rooms', length: 16, width: 10, height: 2.4, status: 'available', libraryHidden: true },
  { type: 'stairs', label: 'Access Stairs', labelId: 'Tangga Akses', category: 'Mezzanine & Rooms', length: 4, width: 1.5, height: 3.2, status: 'operational' },
  { type: 'office', label: 'Office', labelId: 'Kantor (Office)', category: 'Mezzanine & Rooms', length: 10, width: 6, height: 3.2, status: 'operational' },
  { type: 'ac_room', label: 'AC Room', labelId: 'Ruang AC', category: 'Mezzanine & Rooms', length: 10, width: 8, height: 4.0, status: 'available' },
  { type: 'kantin', label: 'Kantin', labelId: 'Kantin', category: 'Mezzanine & Rooms', length: 8, width: 6, height: 3.2, status: 'operational' },
  { type: 'toilet', label: 'Toilet', labelId: 'Toilet', category: 'Mezzanine & Rooms', length: 5, width: 4, height: 3.0, status: 'operational' },
  { type: 'maintenance', label: 'Maintenance Bay', labelId: 'Ruang Maintenance', category: 'Mezzanine & Rooms', length: 6, width: 5, height: 4.0, status: 'operational' },

  // Aisles & MHE (Consolidated into 3 non-overlapping items; MHE class selectable in Properties)
  { type: 'reach_truck_aisle', label: 'MHE Aisle', labelId: 'Lorong MHE', category: 'Aisles & MHE', length: 24, width: 3.5, height: 0.04, status: 'operational' },
  { type: 'pedestrian_path', label: 'Pedestrian Path', labelId: 'Jalur Pejalan Kaki', category: 'Aisles & MHE', length: 20, width: 1.2, height: 0.04, status: 'operational' },
  { type: 'forklift_aisle', label: 'Forklift Turning Area', labelId: 'Area Putar Forklift', category: 'Aisles & MHE', length: 8, width: 8, height: 0.04, status: 'operational' },
  { type: 'hand_trolley_aisle', label: 'Hand Trolley Aisle', labelId: 'Lorong Hand Trolley', category: 'Aisles & MHE', length: 18, width: 0.9, height: 0.04, status: 'operational', libraryHidden: true },
  { type: 'hand_pallet_aisle', label: 'Hand Pallet Aisle', labelId: 'Lorong Hand Pallet', category: 'Aisles & MHE', length: 18, width: 1.7, height: 0.04, status: 'operational', libraryHidden: true },
  { type: 'counterbalance_aisle', label: 'Counterbalance Aisle', labelId: 'Lorong Counterbalance', category: 'Aisles & MHE', length: 24, width: 3.8, height: 0.04, status: 'operational', libraryHidden: true },

  // Operations & Zones
  { type: 'inbound', label: 'Inbound Staging', labelId: 'Staging Inbound', category: 'Operations & Zones', length: 12, width: 6, height: 0.15, status: 'operational' },
  { type: 'outbound', label: 'Outbound Staging', labelId: 'Staging Outbound', category: 'Operations & Zones', length: 12, width: 6, height: 0.15, status: 'operational' },
  { type: 'packing_area', label: 'Packing Area', labelId: 'Area Packing', category: 'Operations & Zones', length: 10, width: 6, height: 2.5, status: 'operational' },
  { type: 'staging_area', label: 'Staging Area', labelId: 'Area Staging', category: 'Operations & Zones', length: 12, width: 6, height: 0.15, status: 'operational' },
  { type: 'loading_area', label: 'Loading Area', labelId: 'Area Loading', category: 'Operations & Zones', length: 10, width: 5, height: 0.15, status: 'operational' },
  { type: 'unloading_area', label: 'Unloading Area', labelId: 'Area Unloading', category: 'Operations & Zones', length: 10, width: 5, height: 0.15, status: 'operational' },
  { type: 'parking', label: 'MHE / Truck Parking', labelId: 'Parkir MHE / Truk', category: 'Operations & Zones', length: 12, width: 4, height: 0.1, status: 'operational' },
  { type: 'fire_equipment', label: 'Fire Equipment', labelId: 'Peralatan Pemadam (APAR)', category: 'Operations & Zones', length: 1.5, width: 1.5, height: 1.8, status: 'operational' },
  { type: 'restricted_area', label: 'Restricted Area', labelId: 'Area Terbatas', category: 'Operations & Zones', length: 6, width: 6, height: 3.0, status: 'restricted' },
  { type: 'customer_area', label: 'Customer Zone', labelId: 'Zona Pelanggan', category: 'Operations & Zones', length: 14, width: 10, height: 4.5, status: 'reserved' },
  { type: 'custom_object', label: 'Custom Object', labelId: 'Objek Kustom', category: 'Operations & Zones', length: 6, width: 6, height: 3.0, status: 'available' },
];

export const OBJECT_LIBRARY_BY_TYPE: ReadonlyMap<LayoutObjectType, LibraryTemplate> = new Map(
  OBJECT_LIBRARY.map((t) => [t.type, t])
);

export const OBJECT_CATEGORIES: readonly string[] = Array.from(
  new Set(OBJECT_LIBRARY.map((t) => t.category))
);

export const OBJECT_LIBRARY_BY_CATEGORY: ReadonlyMap<string, LibraryTemplate[]> = new Map(
  OBJECT_CATEGORIES.map((cat) => [cat, OBJECT_LIBRARY.filter((t) => t.category === cat)])
);

export const VISIBLE_LIBRARY_BY_CATEGORY: ReadonlyMap<string, LibraryTemplate[]> = new Map(
  OBJECT_CATEGORIES.map((cat) => [
    cat,
    OBJECT_LIBRARY.filter((t) => t.category === cat && !t.libraryHidden),
  ])
);

export function getCategoryLabel(category: string, language: LanguageCode): string {
  if (language === 'id') {
    return CATEGORY_LABELS_ID[category] || category;
  }
  return category;
}

export function getTemplateLabel(tpl: LibraryTemplate, language: LanguageCode): string {
  return language === 'id' ? tpl.labelId : tpl.label;
}

export function mheTypeToAisleObjectType(
  mheType: MheType,
  currentType: LayoutObjectType
): LayoutObjectType {
  if (currentType === 'forklift_aisle') return 'forklift_aisle';
  switch (mheType) {
    case 'Hand Trolley':
      return 'hand_trolley_aisle';
    case 'Hand Pallet':
      return 'hand_pallet_aisle';
    case 'Reach Truck':
      return 'reach_truck_aisle';
    case 'Forklift Counterbalance':
    default:
      return 'counterbalance_aisle';
  }
}

export const STATUS_COLORS: Record<ObjectStatus, { fill: string; stroke: string }> = {
  available: { fill: 'rgba(22, 163, 74, 0.25)', stroke: '#16a34a' },
  occupied: { fill: 'rgba(220, 38, 38, 0.26)', stroke: '#dc2626' },
  reserved: { fill: 'rgba(234, 179, 8, 0.28)', stroke: '#ca8a04' },
  operational: { fill: 'rgba(37, 99, 235, 0.20)', stroke: '#2563eb' },
  blocked: { fill: 'rgba(100, 116, 139, 0.35)', stroke: '#475569' },
  restricted: { fill: 'rgba(234, 88, 12, 0.25)', stroke: '#ea580c' },
};

export const PX_PER_METER = 11;
