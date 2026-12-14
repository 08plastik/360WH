import React from 'react';
import {
  calculateFloorStackingMetrics,
  calculateNestainerMetrics,
  calculateSprRackMetrics,
  computeFloorStackFootprintPlan,
  computeFloorStackingAislePlan,
  computeNestainerFootprintPlan,
} from '../../engine/capacity';
import { CargoVisualType, LayoutObject, LayoutObjectType } from '../../types/warehouse';

function buildRectSlotsSvgPath(
  slots: Array<{ x: number; y: number; sx: number; sy: number }>,
  inset = 0
): string {
  if (slots.length === 0) return '';
  const parts: string[] = new Array(slots.length);
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const w = Math.max(0.1, s.sx - inset * 2);
    const h = Math.max(0.1, s.sy - inset * 2);
    const x0 = s.x - w / 2;
    const y0 = s.y - h / 2;
    parts[i] = `M${x0.toFixed(2)} ${y0.toFixed(2)}h${w.toFixed(2)}v${h.toFixed(2)}h${(-w).toFixed(2)}Z`;
  }
  return parts.join('');
}

export function getCargoPatternId2D(cargoType?: CargoVisualType): string {
  switch (cargoType) {
    case 'small_carton_box':
      return 'wh-pat-small-carton';
    case 'polybox':
      return 'wh-pat-polybox';
    case 'resin_bag':
      return 'wh-pat-resin-bag';
    case 'drum':
      return 'wh-pat-drum';
    case 'trolley':
      return 'wh-pat-trolley';
    case 'crate':
      return 'wh-pat-crate';
    case 'steel_coil':
      return 'wh-pat-steel-coil';
    case 'carton_box':
    default:
      return 'wh-pat-wood-pallet';
  }
}

export function getCargoAccentColor2D(cargoType?: CargoVisualType): string {
  switch (cargoType) {
    case 'small_carton_box':
      return '#cfa06b';
    case 'polybox':
      return '#64748b';
    case 'resin_bag':
      return '#cbd5e1';
    case 'drum':
      return '#1d4ed8';
    case 'trolley':
      return '#475569';
    case 'crate':
      return '#0284c7';
    case 'steel_coil':
      return '#64748b';
    case 'carton_box':
    default:
      return '#d9a05b';
  }
}

export interface StorageOccupancy2D {
  isSlotTracked: boolean;
  totalPP: number;
  occupiedPP: number;
  reservedPP: number;
  availablePP: number;
  occupiedRatio: number;
  reservedRatio: number;
}

export function computeStorageOccupancy2D(obj: LayoutObject, actualArea?: number): StorageOccupancy2D {
  if (obj.objectType === 'floor_stacking') {
    const m = calculateFloorStackingMetrics(obj, actualArea);
    const total = Math.max(0, m.totalPP);
    const occ = Math.max(0, Math.min(total, m.occupiedPP));
    return {
      isSlotTracked: true,
      totalPP: total,
      occupiedPP: occ,
      reservedPP: 0,
      availablePP: Math.max(0, total - occ),
      occupiedRatio: total > 0 ? occ / total : 0,
      reservedRatio: 0,
    };
  }
  if (obj.objectType === 'spr_rack' || obj.objectType === 'double_rack' || obj.objectType === 'rack_array') {
    const m = calculateSprRackMetrics(obj);
    const total = Math.max(0, m.totalPP);
    const occ = Math.max(0, Math.min(total, m.occupiedPP));
    const res = Math.max(0, Math.min(total - occ, m.reservedPP));
    return {
      isSlotTracked: true,
      totalPP: total,
      occupiedPP: occ,
      reservedPP: res,
      availablePP: Math.max(0, total - occ - res),
      occupiedRatio: total > 0 ? occ / total : 0,
      reservedRatio: total > 0 ? res / total : 0,
    };
  }
  if (obj.objectType === 'nestainer') {
    const m = calculateNestainerMetrics(obj);
    const total = Math.max(0, m.totalPP);
    const occ = Math.max(0, Math.min(total, m.occupiedPP));
    return {
      isSlotTracked: true,
      totalPP: total,
      occupiedPP: occ,
      reservedPP: 0,
      availablePP: Math.max(0, total - occ),
      occupiedRatio: total > 0 ? occ / total : 0,
      reservedRatio: 0,
    };
  }
  return {
    isSlotTracked: false,
    totalPP: 0,
    occupiedPP: 0,
    reservedPP: 0,
    availablePP: 0,
    occupiedRatio: 0,
    reservedRatio: 0,
  };
}

export interface ArchitecturalStyle2D {
  fill: string;
  stroke: string;
  patternId?: string;
  patternOpacity?: number;
  accentStroke?: string;
}

/**
 * Semi-realistic, high-clarity architectural 2D palette per warehouse object type.
 * Designed so every functional zone is immediately distinguishable at a glance
 * without heavy SVG filters or DOM overhead.
 */
export function getArchitecturalStyle2D(type: LayoutObjectType): ArchitecturalStyle2D {
  switch (type) {
    case 'spr_rack':
    case 'double_rack':
    case 'rack_array':
      return {
        fill: '#e6eef8',
        stroke: '#1e3a8a',
        accentStroke: '#ea580c',
      };
    case 'floor_stacking':
      return {
        fill: '#f5e6cc',
        stroke: '#92400e',
        patternId: 'wh-pat-wood-pallet',
        patternOpacity: 0.9,
      };
    case 'nestainer':
      return {
        fill: '#e0f2fe',
        stroke: '#0369a1',
        patternId: 'wh-pat-nestainer',
        patternOpacity: 0.85,
      };
    case 'steel_shelving':
      return {
        fill: '#e2e8f0',
        stroke: '#334155',
        patternId: 'wh-pat-shelving',
        patternOpacity: 0.85,
      };
    case 'mezzanine_type1':
    case 'mezzanine_type2':
      return {
        fill: '#dde5f0',
        stroke: '#334155',
        patternId: 'wh-pat-mezzanine',
        patternOpacity: 0.85,
        accentStroke: '#eab308',
      };
    case 'stairs':
      return {
        fill: '#cbd5e1',
        stroke: '#334155',
      };
    case 'office':
      return {
        fill: '#f1f5f9',
        stroke: '#1e293b',
        patternId: 'wh-pat-office-tile',
        patternOpacity: 0.75,
        accentStroke: '#0ea5e9',
      };
    case 'ac_room':
      return {
        fill: '#e0f2fe',
        stroke: '#0369a1',
        patternId: 'wh-pat-ac-room',
        patternOpacity: 0.8,
        accentStroke: '#0284c7',
      };
    case 'kantin':
      return {
        fill: '#fef3c7',
        stroke: '#92400e',
        patternId: 'wh-pat-office-tile',
        patternOpacity: 0.65,
      };
    case 'toilet':
      return {
        fill: '#ecfeff',
        stroke: '#0e7490',
        patternId: 'wh-pat-office-tile',
        patternOpacity: 0.75,
      };
    case 'maintenance':
      return {
        fill: '#e5e7eb',
        stroke: '#374151',
        patternId: 'wh-pat-mezzanine',
        patternOpacity: 0.65,
      };
    case 'reach_truck_aisle':
    case 'counterbalance_aisle':
    case 'hand_pallet_aisle':
    case 'hand_trolley_aisle':
    case 'forklift_aisle':
      return {
        fill: '#dbe3ec',
        stroke: '#64748b',
        accentStroke: '#eab308',
      };
    case 'pedestrian_path':
      return {
        fill: '#dcfce7',
        stroke: '#15803d',
        patternId: 'wh-pat-pedestrian',
        patternOpacity: 0.9,
      };
    case 'inbound':
    case 'unloading_area':
      return {
        fill: '#dbeafe',
        stroke: '#1d4ed8',
        patternId: 'wh-pat-staging-bay',
        patternOpacity: 0.65,
        accentStroke: '#2563eb',
      };
    case 'outbound':
    case 'loading_area':
      return {
        fill: '#fef3c7',
        stroke: '#b45309',
        patternId: 'wh-pat-staging-bay',
        patternOpacity: 0.65,
        accentStroke: '#d97706',
      };
    case 'staging_area':
      return {
        fill: '#e0e7ff',
        stroke: '#4338ca',
        patternId: 'wh-pat-staging-bay',
        patternOpacity: 0.6,
        accentStroke: '#eab308',
      };
    case 'packing_area':
      return {
        fill: '#f3e8ff',
        stroke: '#6b21a8',
        patternId: 'wh-pat-office-tile',
        patternOpacity: 0.5,
      };
    case 'parking':
      return {
        fill: '#e2e8f0',
        stroke: '#475569',
        patternId: 'wh-pat-staging-bay',
        patternOpacity: 0.55,
      };
    case 'fire_equipment':
      return {
        fill: '#fee2e2',
        stroke: '#dc2626',
      };
    case 'restricted_area':
      return {
        fill: '#ffedd5',
        stroke: '#c2410c',
        patternId: 'wh-pat-hazard-restricted',
        patternOpacity: 0.85,
      };
    case 'void_exclusion':
      return {
        fill: '#cbd5e1',
        stroke: '#334155',
        patternId: 'wh-pat-void-hatch',
        patternOpacity: 0.9,
      };
    case 'column_square':
    case 'column_rect':
    case 'column_circle':
      return {
        fill: '#475569',
        stroke: '#1e293b',
        patternId: 'wh-pat-column-concrete',
        patternOpacity: 0.8,
        accentStroke: '#f59e0b',
      };
    case 'building_wall':
      return {
        fill: '#334155',
        stroke: '#0f172a',
      };
    case 'loading_door':
      return {
        fill: '#fef08a',
        stroke: '#a16207',
        accentStroke: '#1e293b',
      };
    case 'door':
      return {
        fill: '#e0f2fe',
        stroke: '#0369a1',
      };
    case 'customer_area':
      return {
        fill: 'rgba(248, 250, 252, 0.35)',
        stroke: '#0f172a',
      };
    default:
      return {
        fill: '#f1f5f9',
        stroke: '#475569',
      };
  }
}

/**
 * Shared SVG <pattern> definitions in real-world meter units (patternUnits="userSpaceOnUse").
 * Zero SVG filters — renders natively in one compositor pass for 60fps pan & zoom.
 */
export const WarehouseSvgPatterns: React.FC<{ idPrefix?: string }> = React.memo(({ idPrefix = '' }) => (
  <>
    {/* Subtle polished industrial concrete floor slab joints (6m x 6m bays) */}
    <pattern id={`${idPrefix}wh-pat-concrete-floor`} width="6" height="6" patternUnits="userSpaceOnUse">
      <rect width="6" height="6" fill="#f4f6f9" />
      <path d="M 6 0 L 0 0 0 6" fill="none" stroke="#e2e8f0" strokeWidth="0.06" />
      <circle cx="1.5" cy="1.5" r="0.04" fill="#cbd5e1" opacity="0.55" />
      <circle cx="4.3" cy="2.8" r="0.035" fill="#cbd5e1" opacity="0.45" />
      <circle cx="2.7" cy="4.9" r="0.04" fill="#cbd5e1" opacity="0.5" />
    </pattern>

    {/* Wooden Euro-Pallet + 1 Full-Pallet Master Carton Box (1.2m x 1.0m pitch) */}
    <pattern id={`${idPrefix}wh-pat-wood-pallet`} width="1.35" height="1.15" patternUnits="userSpaceOnUse">
      <rect x="0.07" y="0.07" width="1.21" height="1.01" rx="0.04" fill="#c89b64" stroke="#854d0e" strokeWidth="0.05" />
      <rect x="0.1" y="0.1" width="1.15" height="0.95" rx="0.03" fill="#e2be8a" stroke="#9a6b35" strokeWidth="0.045" />
      <line x1="0.11" y1="0.575" x2="1.24" y2="0.575" stroke="#b98a52" strokeWidth="0.07" opacity="0.7" />
      <rect x="0.18" y="0.18" width="0.28" height="0.18" fill="#f8fafc" opacity="0.85" />
    </pattern>

    {/* Small Stacked Carton Boxes (2x2 multi-box pallet top-down grid) */}
    <pattern id={`${idPrefix}wh-pat-small-carton`} width="1.35" height="1.15" patternUnits="userSpaceOnUse">
      <rect x="0.07" y="0.07" width="1.21" height="1.01" rx="0.04" fill="#b98952" stroke="#854d0e" strokeWidth="0.04" />
      <rect x="0.12" y="0.12" width="0.52" height="0.42" rx="0.02" fill="#e6c89c" stroke="#854d0e" strokeWidth="0.035" />
      <line x1="0.12" y1="0.33" x2="0.64" y2="0.33" stroke="#b4834b" strokeWidth="0.04" />
      <rect x="0.7" y="0.12" width="0.52" height="0.42" rx="0.02" fill="#d9b482" stroke="#854d0e" strokeWidth="0.035" />
      <line x1="0.7" y1="0.33" x2="1.22" y2="0.33" stroke="#a6753d" strokeWidth="0.04" />
      <rect x="0.12" y="0.6" width="0.52" height="0.42" rx="0.02" fill="#d9b482" stroke="#854d0e" strokeWidth="0.035" />
      <line x1="0.12" y1="0.81" x2="0.64" y2="0.81" stroke="#a6753d" strokeWidth="0.04" />
      <rect x="0.7" y="0.6" width="0.52" height="0.42" rx="0.02" fill="#e6c89c" stroke="#854d0e" strokeWidth="0.035" />
      <line x1="0.7" y1="0.81" x2="1.22" y2="0.81" stroke="#b4834b" strokeWidth="0.04" />
    </pattern>

    {/* Industrial Collapsible Polybox (Heavy-duty ribbed plastic pallet box) */}
    <pattern id={`${idPrefix}wh-pat-polybox`} width="1.35" height="1.15" patternUnits="userSpaceOnUse">
      <rect x="0.07" y="0.07" width="1.21" height="1.01" rx="0.05" fill="#475569" stroke="#1e293b" strokeWidth="0.06" />
      <rect x="0.16" y="0.16" width="1.03" height="0.83" rx="0.03" fill="#cbd5e1" stroke="#334155" strokeWidth="0.045" />
      <line x1="0.16" y1="0.44" x2="1.19" y2="0.44" stroke="#64748b" strokeWidth="0.035" />
      <line x1="0.16" y1="0.72" x2="1.19" y2="0.72" stroke="#64748b" strokeWidth="0.035" />
      <line x1="0.5" y1="0.16" x2="0.5" y2="0.99" stroke="#64748b" strokeWidth="0.035" />
      <line x1="0.85" y1="0.16" x2="0.85" y2="0.99" stroke="#64748b" strokeWidth="0.035" />
      <rect x="0.55" y="0.08" width="0.25" height="0.08" fill="#0284c7" />
      <rect x="0.55" y="0.99" width="0.25" height="0.08" fill="#0284c7" />
    </pattern>

    {/* Available Empty Slot Green Boxes ("kotak hijau") */}
    <pattern id={`${idPrefix}wh-pat-avail-slots`} width="1.35" height="1.15" patternUnits="userSpaceOnUse">
      <rect x="0.08" y="0.08" width="1.19" height="0.99" rx="0.05" fill="#dcfce7" stroke="#16a34a" strokeWidth="0.07" />
      <rect x="0.22" y="0.2" width="0.91" height="0.75" rx="0.03" fill="none" stroke="#22c55e" strokeWidth="0.035" strokeDasharray="0.16 0.1" />
    </pattern>

    {/* Resin Bag / FIBC Jumbo Sack top-down grid */}
    <pattern id={`${idPrefix}wh-pat-resin-bag`} width="1.35" height="1.15" patternUnits="userSpaceOnUse">
      <rect x="0.07" y="0.07" width="1.21" height="1.01" rx="0.04" fill="#c89b64" stroke="#854d0e" strokeWidth="0.04" />
      <rect x="0.14" y="0.14" width="1.07" height="0.87" rx="0.14" fill="#f8fafc" stroke="#64748b" strokeWidth="0.05" />
      <circle cx="0.675" cy="0.575" r="0.16" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="0.04" />
      <circle cx="0.24" cy="0.24" r="0.06" fill="#2563eb" />
      <circle cx="1.11" cy="0.24" r="0.06" fill="#2563eb" />
      <circle cx="0.24" cy="0.91" r="0.06" fill="#2563eb" />
      <circle cx="1.11" cy="0.91" r="0.06" fill="#2563eb" />
    </pattern>

    {/* Industrial 200L Drums (4 drums per pallet) */}
    <pattern id={`${idPrefix}wh-pat-drum`} width="1.35" height="1.15" patternUnits="userSpaceOnUse">
      <rect x="0.07" y="0.07" width="1.21" height="1.01" rx="0.04" fill="#c89b64" stroke="#854d0e" strokeWidth="0.04" />
      <circle cx="0.41" cy="0.35" r="0.21" fill="#1d4ed8" stroke="#1e3a8a" strokeWidth="0.045" />
      <circle cx="0.94" cy="0.35" r="0.21" fill="#1d4ed8" stroke="#1e3a8a" strokeWidth="0.045" />
      <circle cx="0.41" cy="0.8" r="0.21" fill="#2563eb" stroke="#1e3a8a" strokeWidth="0.045" />
      <circle cx="0.94" cy="0.8" r="0.21" fill="#2563eb" stroke="#1e3a8a" strokeWidth="0.045" />
      <circle cx="0.41" cy="0.35" r="0.04" fill="#e2e8f0" />
      <circle cx="0.94" cy="0.35" r="0.04" fill="#e2e8f0" />
    </pattern>

    {/* Warehouse Trolley / Roll Cage top-down grid */}
    <pattern id={`${idPrefix}wh-pat-trolley`} width="1.35" height="1.15" patternUnits="userSpaceOnUse">
      <rect x="0.1" y="0.1" width="1.15" height="0.95" rx="0.06" fill="#cbd5e1" stroke="#334155" strokeWidth="0.07" />
      <rect x="0.22" y="0.2" width="0.82" height="0.75" fill="#94a3b8" fillOpacity="0.45" stroke="#475569" strokeWidth="0.035" />
      <line x1="1.12" y1="0.14" x2="1.12" y2="1.01" stroke="#ea580c" strokeWidth="0.09" />
    </pattern>

    {/* Industrial Plastic Crate top-down grid */}
    <pattern id={`${idPrefix}wh-pat-crate`} width="1.35" height="1.15" patternUnits="userSpaceOnUse">
      <rect x="0.07" y="0.07" width="1.21" height="1.01" rx="0.04" fill="#1e40af" stroke="#1e3a8a" strokeWidth="0.05" />
      <rect x="0.14" y="0.14" width="0.5" height="0.4" fill="#3b82f6" stroke="#1d4ed8" strokeWidth="0.035" />
      <rect x="0.7" y="0.14" width="0.5" height="0.4" fill="#3b82f6" stroke="#1d4ed8" strokeWidth="0.035" />
      <rect x="0.14" y="0.6" width="0.5" height="0.4" fill="#2563eb" stroke="#1d4ed8" strokeWidth="0.035" />
      <rect x="0.7" y="0.6" width="0.5" height="0.4" fill="#2563eb" stroke="#1d4ed8" strokeWidth="0.035" />
    </pattern>

    {/* Industrial Roll / Coil top-down grid */}
    <pattern id={`${idPrefix}wh-pat-steel-coil`} width="1.35" height="1.15" patternUnits="userSpaceOnUse">
      <rect x="0.07" y="0.07" width="1.21" height="1.01" rx="0.04" fill="#c89b64" stroke="#854d0e" strokeWidth="0.04" />
      <rect x="0.15" y="0.18" width="1.05" height="0.79" rx="0.18" fill="#94a3b8" stroke="#334155" strokeWidth="0.05" />
      <line x1="0.42" y1="0.18" x2="0.42" y2="0.97" stroke="#f8fafc" strokeWidth="0.06" opacity="0.75" />
      <line x1="0.93" y1="0.18" x2="0.93" y2="0.97" stroke="#f8fafc" strokeWidth="0.06" opacity="0.75" />
    </pattern>

    {/* Nestainer tubular steel modular frame grid (1.45m x 1.25m pitch) */}
    <pattern id={`${idPrefix}wh-pat-nestainer`} width="1.45" height="1.25" patternUnits="userSpaceOnUse">
      <rect x="0.08" y="0.08" width="1.29" height="1.09" fill="#bae6fd" fillOpacity="0.55" stroke="#0369a1" strokeWidth="0.06" />
      <rect x="0.08" y="0.08" width="0.14" height="0.14" fill="#0c4a6e" />
      <rect x="1.23" y="0.08" width="0.14" height="0.14" fill="#0c4a6e" />
      <rect x="0.08" y="1.03" width="0.14" height="0.14" fill="#0c4a6e" />
      <rect x="1.23" y="1.03" width="0.14" height="0.14" fill="#0c4a6e" />
      <line x1="0.22" y1="0.625" x2="1.23" y2="0.625" stroke="#0284c7" strokeWidth="0.035" strokeDasharray="0.15 0.1" />
    </pattern>

    {/* Steel shelving compact slat deck */}
    <pattern id={`${idPrefix}wh-pat-shelving`} width="1.2" height="0.6" patternUnits="userSpaceOnUse">
      <rect width="1.2" height="0.6" fill="#cbd5e1" fillOpacity="0.45" />
      <line x1="0" y1="0.3" x2="1.2" y2="0.3" stroke="#64748b" strokeWidth="0.035" />
      <line x1="0.6" y1="0" x2="0.6" y2="0.6" stroke="#475569" strokeWidth="0.045" />
    </pattern>

    {/* Mezzanine galvanized steel deck subtle diagonal pattern */}
    <pattern id={`${idPrefix}wh-pat-mezzanine`} width="1.0" height="1.0" patternUnits="userSpaceOnUse">
      <rect width="1.0" height="1.0" fill="#e2e8f0" fillOpacity="0.5" />
      <path d="M 0 1 L 1 0 M -0.25 0.25 L 0.25 -0.25 M 0.75 1.25 L 1.25 0.75" stroke="#64748b" strokeWidth="0.045" opacity="0.55" />
    </pattern>

    {/* Safety green pedestrian walkway with crisp white stripes */}
    <pattern id={`${idPrefix}wh-pat-pedestrian`} width="1.2" height="1.2" patternUnits="userSpaceOnUse">
      <rect width="1.2" height="1.2" fill="#22c55e" fillOpacity="0.26" />
      <path d="M 0 1.2 L 1.2 0 M -0.3 0.3 L 0.3 -0.3 M 0.9 1.5 L 1.5 0.9" stroke="#ffffff" strokeWidth="0.18" opacity="0.72" />
    </pattern>

    {/* Staging / Inbound / Outbound epoxy bay stripes */}
    <pattern id={`${idPrefix}wh-pat-staging-bay`} width="2.4" height="2.4" patternUnits="userSpaceOnUse">
      <path d="M 2.4 0 L 0 0 0 2.4" fill="none" stroke="#64748b" strokeWidth="0.04" strokeDasharray="0.25 0.2" opacity="0.45" />
    </pattern>

    {/* Office / Room clean architectural floor tiles */}
    <pattern id={`${idPrefix}wh-pat-office-tile`} width="1.2" height="1.2" patternUnits="userSpaceOnUse">
      <path d="M 1.2 0 L 0 0 0 1.2" fill="none" stroke="#94a3b8" strokeWidth="0.04" opacity="0.45" />
    </pattern>

    {/* AC / Cold Room insulated panel & cooling vent dots */}
    <pattern id={`${idPrefix}wh-pat-ac-room`} width="1.5" height="1.5" patternUnits="userSpaceOnUse">
      <path d="M 1.5 0 L 0 0 0 1.5" fill="none" stroke="#38bdf8" strokeWidth="0.045" opacity="0.5" />
      <circle cx="0.75" cy="0.75" r="0.09" fill="#0284c7" opacity="0.28" />
    </pattern>

    {/* Restricted area diagonal orange-amber safety hazard */}
    <pattern id={`${idPrefix}wh-pat-hazard-restricted`} width="1.2" height="1.2" patternUnits="userSpaceOnUse">
      <path d="M 0 1.2 L 1.2 0 M -0.3 0.3 L 0.3 -0.3 M 0.9 1.5 L 1.5 0.9" stroke="#ea580c" strokeWidth="0.14" opacity="0.34" />
    </pattern>

    {/* Void structural cross-hatch */}
    <pattern id={`${idPrefix}wh-pat-void-hatch`} width="1.2" height="1.2" patternUnits="userSpaceOnUse">
      <path d="M 0 1.2 L 1.2 0 M 0 0 L 1.2 1.2" stroke="#475569" strokeWidth="0.06" opacity="0.55" />
    </pattern>

    {/* Concrete column architectural hatch */}
    <pattern id={`${idPrefix}wh-pat-column-concrete`} width="0.4" height="0.4" patternUnits="userSpaceOnUse">
      <path d="M 0 0.4 L 0.4 0" stroke="#94a3b8" strokeWidth="0.05" opacity="0.65" />
    </pattern>
  </>
));

WarehouseSvgPatterns.displayName = 'WarehouseSvgPatterns';

/**
 * Lightweight local-space architectural detailing overlaid inside rectangular/circular objects.
 * Uses minimal SVG primitives (< 8 elements per object) so 150+ objects stay responsive.
 */
export const ObjectArchitecturalDetails2D: React.FC<{
  obj: LayoutObject;
  statusAccent?: string;
  idPrefix?: string;
}> = React.memo(({ obj, statusAccent, idPrefix = '' }) => {
  if (obj.geometryType === 'polygon') return null;
  const L = Math.max(0.2, obj.length);
  const W = Math.max(0.2, obj.width);
  const halfL = L / 2;
  const halfW = W / 2;
  const type = obj.objectType;

  // SPR Single / Double / Array Racks: steel uprights + orange rails + exact per-slot occupied/reserved/available pallets
  if (type === 'spr_rack' || type === 'double_rack' || type === 'rack_array') {
    const sprMetrics = calculateSprRackMetrics(obj);
    const rawBays = sprMetrics.bays || Math.max(1, Math.round(L / 2.7));
    const displayBays = Math.min(48, Math.max(1, rawBays));
    const spr = obj.properties.spr;
    const levels = Math.max(1, Math.min(7, Math.round(spr?.levels || sprMetrics.levels || 4)));
    const ppPerBay = Math.max(1, Math.min(3, Math.round(spr?.ppPerBayLevel || sprMetrics.ppPerBayLevel || 2)));
    const isDouble = spr
      ? spr.rackType === 'double' || spr.rackType === 'back_to_back'
      : type === 'double_rack';
    const bayStep = L / displayBays;
    const uprightLines: string[] = [];
    for (let i = 1; i < displayBays; i++) {
      const bx = -halfL + i * bayStep;
      uprightLines.push(`M ${bx.toFixed(2)} ${(-halfW).toFixed(2)} V ${halfW.toFixed(2)}`);
    }

    const depthRows = isDouble ? [-W * 0.25, W * 0.25] : [0];
    const maxPalletDepth = Math.max(0.45, isDouble ? W * 0.44 : W - 0.24);
    const slotW = Math.max(0.3, (bayStep - 0.18) / ppPerBay);
    const palletW = Math.max(0.25, Math.min(slotW - 0.06, spr?.palletLength || 1.2));
    const palletD = Math.max(0.25, Math.min(maxPalletDepth, spr?.palletWidth || 1.0));

    // Match SprRack3D exact bay-by-bay, ppPerBay, depthRow, level enumeration order
    const totalColumns = displayBays * ppPerBay * depthRows.length;
    const totalVisualSlots = totalColumns * levels;
    const safeTotal = Math.max(1, sprMetrics.totalPP);
    const clampedOcc = Math.max(0, Math.min(safeTotal, sprMetrics.occupiedPP));
    const clampedRes = Math.max(0, Math.min(safeTotal - clampedOcc, sprMetrics.reservedPP));
    const occSlotCount =
      clampedOcc >= safeTotal
        ? totalVisualSlots
        : safeTotal === totalVisualSlots
          ? clampedOcc
          : clampedOcc > 0
            ? Math.min(totalVisualSlots, Math.max(1, Math.round((clampedOcc / safeTotal) * totalVisualSlots)))
            : 0;
    const resSlotCount =
      clampedOcc >= safeTotal
        ? 0
        : safeTotal === totalVisualSlots
          ? clampedRes
          : clampedRes > 0
            ? Math.min(totalVisualSlots - occSlotCount, Math.max(1, Math.round((clampedRes / safeTotal) * totalVisualSlots)))
            : 0;

    const occSlots: Array<{ x: number; y: number; sx: number; sy: number }> = [];
    const resSlots: Array<{ x: number; y: number; sx: number; sy: number }> = [];
    const availSlots: Array<{ x: number; y: number; sx: number; sy: number }> = [];

    let colIdx = 0;
    for (let bi = 0; bi < displayBays; bi++) {
      const bayStartX = -halfL + bi * bayStep + 0.09;
      for (let pi = 0; pi < ppPerBay; pi++) {
        const px = bayStartX + (pi + 0.5) * slotW;
        for (let di = 0; di < depthRows.length; di++) {
          const py = depthRows[di];
          const firstSlotIdx = colIdx * levels;
          const lastSlotIdx = firstSlotIdx + levels - 1;
          const rect = { x: px, y: py, sx: palletW, sy: palletD };
          if (firstSlotIdx < occSlotCount) {
            occSlots.push(rect);
          } else if (firstSlotIdx < occSlotCount + resSlotCount && lastSlotIdx >= occSlotCount) {
            resSlots.push(rect);
          } else {
            availSlots.push(rect);
          }
          colIdx++;
        }
      }
    }

    const occPath = buildRectSlotsSvgPath(occSlots);
    const resPath = buildRectSlotsSvgPath(resSlots);
    const availPath = buildRectSlotsSvgPath(availSlots);
    const cargoAccent = getCargoAccentColor2D(obj.properties.cargoVisualType);
    const cargoPat = getCargoPatternId2D(obj.properties.cargoVisualType);
    const sprClipId = `${idPrefix}spr-occ-${obj.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

    return (
      <g
        transform={`translate(${obj.x}, ${obj.y}) rotate(${obj.rotation})`}
        pointerEvents="none"
        data-testid="spr-exact-slots-2d"
        data-slot-count={totalColumns}
      >
        {/* Occupied individual pallet positions matching exact occupiedPP */}
        {occPath && (
          <>
            <defs>
              <clipPath id={sprClipId}>
                <path d={occPath} />
              </clipPath>
            </defs>
            <path d={occPath} fill={cargoAccent} fillOpacity={0.28} />
            <rect
              x={-halfL}
              y={-halfW}
              width={L}
              height={W}
              fill={`url(#${idPrefix}${cargoPat})`}
              fillOpacity={0.92}
              clipPath={`url(#${sprClipId})`}
            />
            <path d={occPath} fill="none" stroke="#92400e" strokeWidth={0.055} />
          </>
        )}
        {/* Reserved amber individual pallet positions */}
        {resPath && (
          <path d={resPath} fill="#fef08a" stroke="#ca8a04" strokeWidth={0.06} />
        )}
        {/* Available empty slots shown clearly as individual green pallet boxes ("kotak hijau") */}
        {availPath && (
          <path d={availPath} fill="#dcfce7" stroke="#16a34a" strokeWidth={0.07} />
        )}
        {/* Orange longitudinal load beams along front & back */}
        <line x1={-halfL} y1={-halfW + 0.08} x2={halfL} y2={-halfW + 0.08} stroke="#ea580c" strokeWidth={0.14} />
        <line x1={-halfL} y1={halfW - 0.08} x2={halfL} y2={halfW - 0.08} stroke="#ea580c" strokeWidth={0.14} />
        {/* Center flue-space divider for back-to-back double racks */}
        {isDouble && W >= 1.6 && (
          <line x1={-halfL} y1={0} x2={halfL} y2={0} stroke="#1e3a8a" strokeWidth={0.12} strokeDasharray="0.4 0.15" />
        )}
        {/* Blue steel upright bay dividers */}
        {uprightLines.length > 0 && (
          <path d={uprightLines.join(' ')} stroke="#1e3a8a" strokeWidth={0.09} opacity={0.85} />
        )}
        {statusAccent && (
          <rect x={-halfL} y={-halfW} width={Math.min(0.38, L * 0.1)} height={W} fill={statusAccent} opacity={0.85} />
        )}
      </g>
    );
  }

  // MHE Aisles (Reach Truck, Counterbalance, Hand Pallet, Hand Trolley)
  if (
    type === 'reach_truck_aisle' ||
    type === 'counterbalance_aisle' ||
    type === 'hand_pallet_aisle' ||
    type === 'hand_trolley_aisle'
  ) {
    const horizontal = L >= W;
    const major = horizontal ? L : W;
    const minor = horizontal ? W : L;
    const arrowOffset = Math.min(major * 0.26, 6);
    const arrowSize = Math.min(minor * 0.22, 0.75);

    return (
      <g
        transform={`translate(${obj.x}, ${obj.y}) rotate(${obj.rotation + (horizontal ? 0 : 90)})`}
        pointerEvents="none"
      >
        {/* Safety yellow side lane lines */}
        <line
          x1={-major / 2 + 0.1}
          y1={-minor / 2 + 0.12}
          x2={major / 2 - 0.1}
          y2={-minor / 2 + 0.12}
          stroke="#eab308"
          strokeWidth={0.12}
        />
        <line
          x1={-major / 2 + 0.1}
          y1={minor / 2 - 0.12}
          x2={major / 2 - 0.1}
          y2={minor / 2 - 0.12}
          stroke="#eab308"
          strokeWidth={0.12}
        />
        {/* Dashed centerline */}
        <line
          x1={-major / 2 + 0.4}
          y1={0}
          x2={major / 2 - 0.4}
          y2={0}
          stroke="#f59e0b"
          strokeWidth={0.08}
          strokeDasharray="0.9 0.7"
          opacity={0.85}
        />
        {/* Directional flow chevrons */}
        {major >= 5 && (
          <path
            d={`M ${-arrowOffset - arrowSize} ${-arrowSize * 0.7} L ${-arrowOffset} 0 L ${-arrowOffset - arrowSize} ${arrowSize * 0.7} M ${arrowOffset - arrowSize} ${-arrowSize * 0.7} L ${arrowOffset} 0 L ${arrowOffset - arrowSize} ${arrowSize * 0.7}`}
            fill="none"
            stroke="#ca8a04"
            strokeWidth={0.11}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.75}
          />
        )}
      </g>
    );
  }

  // Forklift Turning Area: turning radius circle + corner safety brackets
  if (type === 'forklift_aisle') {
    const r = Math.max(0.4, Math.min(halfL, halfW) * 0.72);
    return (
      <g transform={`translate(${obj.x}, ${obj.y}) rotate(${obj.rotation})`} pointerEvents="none">
        <circle
          cx={0}
          cy={0}
          r={r}
          fill="none"
          stroke="#eab308"
          strokeWidth={0.12}
          strokeDasharray="0.55 0.35"
        />
        <circle cx={0} cy={0} r={0.22} fill="#eab308" opacity={0.85} />
      </g>
    );
  }

  // Pedestrian Path: crisp safety green borders
  if (type === 'pedestrian_path') {
    const horizontal = L >= W;
    const major = horizontal ? L : W;
    const minor = horizontal ? W : L;
    return (
      <g
        transform={`translate(${obj.x}, ${obj.y}) rotate(${obj.rotation + (horizontal ? 0 : 90)})`}
        pointerEvents="none"
      >
        <line x1={-major / 2} y1={-minor / 2 + 0.08} x2={major / 2} y2={-minor / 2 + 0.08} stroke="#15803d" strokeWidth={0.1} />
        <line x1={-major / 2} y1={minor / 2 - 0.08} x2={major / 2} y2={minor / 2 - 0.08} stroke="#15803d" strokeWidth={0.1} />
      </g>
    );
  }

  // Mezzanine: safety yellow perimeter guardrail + structural corner columns
  if (type === 'mezzanine_type1' || type === 'mezzanine_type2') {
    const inset = Math.min(0.22, Math.min(L, W) * 0.08);
    const colSize = Math.min(0.45, Math.min(L, W) * 0.1);
    return (
      <g transform={`translate(${obj.x}, ${obj.y}) rotate(${obj.rotation})`} pointerEvents="none">
        <rect
          x={-halfL + inset}
          y={-halfW + inset}
          width={Math.max(0.2, L - inset * 2)}
          height={Math.max(0.2, W - inset * 2)}
          fill="none"
          stroke="#eab308"
          strokeWidth={0.13}
          strokeDasharray="0.7 0.25"
        />
        <rect x={-halfL + 0.12} y={-halfW + 0.12} width={colSize} height={colSize} fill="#1e293b" />
        <rect x={halfL - 0.12 - colSize} y={-halfW + 0.12} width={colSize} height={colSize} fill="#1e293b" />
        <rect x={-halfL + 0.12} y={halfW - 0.12 - colSize} width={colSize} height={colSize} fill="#1e293b" />
        <rect x={halfL - 0.12 - colSize} y={halfW - 0.12 - colSize} width={colSize} height={colSize} fill="#1e293b" />
      </g>
    );
  }

  // Office / Kantin / Toilet / Maintenance: architectural glazing strip + interior wall frame
  // (AC Room intentionally excluded so Rectangle, Polygon, and L-Shape stay 100% identical with solid white walls & no glass)
  if (type === 'office' || type === 'kantin' || type === 'toilet' || type === 'maintenance') {
    const glazingColor = '#38bdf8';
    return (
      <g transform={`translate(${obj.x}, ${obj.y}) rotate(${obj.rotation})`} pointerEvents="none">
        {/* Glazed front window band */}
        <line
          x1={-halfL * 0.65}
          y1={halfW - 0.08}
          x2={halfL * 0.65}
          y2={halfW - 0.08}
          stroke={glazingColor}
          strokeWidth={0.22}
        />
        {/* Inner architectural wall trim */}
        <rect
          x={-halfL + 0.22}
          y={-halfW + 0.22}
          width={Math.max(0.1, L - 0.44)}
          height={Math.max(0.1, W - 0.44)}
          fill="none"
          stroke="#64748b"
          strokeWidth={0.05}
          opacity={0.55}
        />
      </g>
    );
  }

  // Stairs: stepped tread lines + up direction arrow
  if (type === 'stairs') {
    const steps = Math.min(12, Math.max(4, Math.round(L * 2.2)));
    const stepPaths: string[] = [];
    for (let i = 1; i < steps; i++) {
      const sx = -halfL + (i * L) / steps;
      stepPaths.push(`M ${sx.toFixed(2)} ${(-halfW).toFixed(2)} V ${halfW.toFixed(2)}`);
    }
    return (
      <g transform={`translate(${obj.x}, ${obj.y}) rotate(${obj.rotation})`} pointerEvents="none">
        <path d={stepPaths.join(' ')} stroke="#475569" strokeWidth={0.07} />
        <line x1={-halfL + 0.3} y1={0} x2={halfL - 0.3} y2={0} stroke="#0f172a" strokeWidth={0.09} />
        <path
          d={`M ${halfL - 0.65} -0.3 L ${halfL - 0.25} 0 L ${halfL - 0.65} 0.3`}
          fill="none"
          stroke="#0f172a"
          strokeWidth={0.09}
        />
      </g>
    );
  }

  // Staging / Inbound / Outbound / Loading / Unloading: dashed safety bay border + direction cue
  if (
    type === 'staging_area' ||
    type === 'inbound' ||
    type === 'outbound' ||
    type === 'loading_area' ||
    type === 'unloading_area'
  ) {
    const inset = Math.min(0.28, Math.min(L, W) * 0.08);
    const borderCol = type === 'inbound' || type === 'unloading_area' ? '#2563eb' : '#d97706';
    return (
      <g transform={`translate(${obj.x}, ${obj.y}) rotate(${obj.rotation})`} pointerEvents="none">
        <rect
          x={-halfL + inset}
          y={-halfW + inset}
          width={Math.max(0.2, L - inset * 2)}
          height={Math.max(0.2, W - inset * 2)}
          fill="none"
          stroke={borderCol}
          strokeWidth={0.11}
          strokeDasharray="0.6 0.35"
          opacity={0.75}
        />
      </g>
    );
  }

  // Loading Dock Door: roller shutter slats + twin yellow safety bollards
  if (type === 'loading_door') {
    return (
      <g transform={`translate(${obj.x}, ${obj.y}) rotate(${obj.rotation})`} pointerEvents="none">
        <line x1={-halfL + 0.15} y1={0} x2={halfL - 0.15} y2={0} stroke="#78350f" strokeWidth={0.1} strokeDasharray="0.35 0.15" />
        <circle cx={-halfL - 0.18} cy={0} r={0.16} fill="#eab308" stroke="#854d0e" strokeWidth={0.05} />
        <circle cx={halfL + 0.18} cy={0} r={0.16} fill="#eab308" stroke="#854d0e" strokeWidth={0.05} />
      </g>
    );
  }

  // Fire Equipment: crisp safety red cross/ring marker
  if (type === 'fire_equipment') {
    const r = Math.min(halfL, halfW) * 0.55;
    return (
      <g transform={`translate(${obj.x}, ${obj.y}) rotate(${obj.rotation})`} pointerEvents="none">
        <circle cx={0} cy={0} r={r} fill="#dc2626" />
        <circle cx={0} cy={0} r={r * 0.45} fill="#ffffff" />
      </g>
    );
  }

  // Structural Columns: concrete core + yellow safety bumper ring
  if (type === 'column_square' || type === 'column_rect' || type === 'column_circle') {
    return (
      <g transform={`translate(${obj.x}, ${obj.y}) rotate(${obj.rotation})`} pointerEvents="none">
        {type === 'column_circle' ? (
          <circle cx={0} cy={0} r={Math.max(0.1, halfL * 0.85)} fill="none" stroke="#f59e0b" strokeWidth={0.08} />
        ) : (
          <path
            d={`M ${-halfL} ${-halfW} L ${halfL} ${halfW} M ${halfL} ${-halfW} L ${-halfL} ${halfW}`}
            stroke="#f59e0b"
            strokeWidth={0.06}
            opacity={0.75}
          />
        )}
      </g>
    );
  }

  // Floor Stacking: internal MHE aisle lanes (in aisle_layout mode) + optional status frame
  if (type === 'floor_stacking') {
    const fs = obj.properties.floorStacking;
    const hasInternalAisles =
      fs?.aisleMode === 'aisle_layout' && (fs.internalAisleWidth ?? 0) > 0.05;
    const aislePlan = hasInternalAisles
      ? computeFloorStackingAislePlan({
          length: L,
          width: W,
          palletLength: fs?.palletLength || 1.2,
          palletWidth: fs?.palletWidth || 1.0,
          palletGap: fs?.palletGap ?? 0.1,
          internalAisleWidth: fs?.internalAisleWidth ?? 0,
          rowsPerBlock: fs?.rowsPerBlock ?? 2,
          aisleOrientation: fs?.aisleOrientation ?? 'horizontal',
        })
      : null;

    if (!statusAccent && (!aislePlan || aislePlan.aisleBands.length === 0)) {
      return null;
    }

    return (
      <g transform={`translate(${obj.x}, ${obj.y}) rotate(${obj.rotation})`} pointerEvents="none">
        {aislePlan &&
          aislePlan.aisleBands.map((band, idx) =>
            aislePlan.aisleOrientation === 'vertical' ? (
              <g key={`fs-aisle-v-${idx}`} data-testid="fs-internal-aisle-2d">
                <rect
                  x={band.centerOffset - band.width / 2}
                  y={-halfW + 0.06}
                  width={band.width}
                  height={Math.max(0.2, W - 0.12)}
                  fill="#dbe3ec"
                  fillOpacity={0.94}
                />
                <line
                  x1={band.centerOffset - band.width / 2 + 0.06}
                  y1={-halfW + 0.1}
                  x2={band.centerOffset - band.width / 2 + 0.06}
                  y2={halfW - 0.1}
                  stroke="#eab308"
                  strokeWidth={0.1}
                />
                <line
                  x1={band.centerOffset + band.width / 2 - 0.06}
                  y1={-halfW + 0.1}
                  x2={band.centerOffset + band.width / 2 - 0.06}
                  y2={halfW - 0.1}
                  stroke="#eab308"
                  strokeWidth={0.1}
                />
                <line
                  x1={band.centerOffset}
                  y1={-halfW + 0.25}
                  x2={band.centerOffset}
                  y2={halfW - 0.25}
                  stroke="#f59e0b"
                  strokeWidth={0.07}
                  strokeDasharray="0.7 0.5"
                />
              </g>
            ) : (
              <g key={`fs-aisle-h-${idx}`} data-testid="fs-internal-aisle-2d">
                <rect
                  x={-halfL + 0.06}
                  y={band.centerOffset - band.width / 2}
                  width={Math.max(0.2, L - 0.12)}
                  height={band.width}
                  fill="#dbe3ec"
                  fillOpacity={0.94}
                />
                <line
                  x1={-halfL + 0.1}
                  y1={band.centerOffset - band.width / 2 + 0.06}
                  x2={halfL - 0.1}
                  y2={band.centerOffset - band.width / 2 + 0.06}
                  stroke="#eab308"
                  strokeWidth={0.1}
                />
                <line
                  x1={-halfL + 0.1}
                  y1={band.centerOffset + band.width / 2 - 0.06}
                  x2={halfL - 0.1}
                  y2={band.centerOffset + band.width / 2 - 0.06}
                  stroke="#eab308"
                  strokeWidth={0.1}
                />
                <line
                  x1={-halfL + 0.25}
                  y1={band.centerOffset}
                  x2={halfL - 0.25}
                  y2={band.centerOffset}
                  stroke="#f59e0b"
                  strokeWidth={0.07}
                  strokeDasharray="0.7 0.5"
                />
              </g>
            )
          )}
        {statusAccent && (
          <rect
            x={-halfL + 0.08}
            y={-halfW + 0.08}
            width={Math.max(0.2, L - 0.16)}
            height={Math.max(0.2, W - 0.16)}
            fill="none"
            stroke={statusAccent}
            strokeWidth={0.14}
            opacity={0.75}
          />
        )}
      </g>
    );
  }

  return null;
});

ObjectArchitecturalDetails2D.displayName = 'ObjectArchitecturalDetails2D';

/**
 * Renders exact 1:1 pallet footprint slots (occupied cargo vs green available slot boxes)
 * using the shared `computeFloorStackFootprintPlan` / `computeNestainerFootprintPlan` planners
 * so 2D Layout Editor, 2D Warehouse Viewer, and 3D Warehouse Viewer display identical pallet counts,
 * positions, gaps, and internal aisles.
 */
export const StorageOccupancyFill2D: React.FC<{
  obj: LayoutObject;
  polyPointsStr: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  area: number;
  idPrefix?: string;
  patternOpacity?: number;
}> = React.memo(
  ({ obj, polyPointsStr, minX, maxX, minY, maxY, area, idPrefix = '', patternOpacity = 0.92 }) => {
    if (obj.objectType !== 'floor_stacking' && obj.objectType !== 'nestainer') return null;

    const occ = computeStorageOccupancy2D(obj, area);
    const cargoPat =
      obj.objectType === 'nestainer' && !obj.properties.cargoVisualType
        ? 'wh-pat-nestainer'
        : getCargoPatternId2D(obj.properties.cargoVisualType);
    const cargoAccent = getCargoAccentColor2D(obj.properties.cargoVisualType);
    const isPoly = Boolean(obj.geometryType === 'polygon' && obj.polygonPoints && obj.polygonPoints.length >= 3);
    const safeId = obj.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const polySpanX = Math.max(0.1, maxX - minX);
    const polySpanY = Math.max(0.1, maxY - minY);

    if (obj.objectType === 'floor_stacking') {
      const fs = obj.properties.floorStacking;
      const plan = computeFloorStackFootprintPlan({
        length: obj.length,
        width: obj.width,
        palletLength: fs?.palletLength || 1.2,
        palletWidth: fs?.palletWidth || 1.0,
        aisleMode: fs?.aisleMode,
        aisleAccessFactor: fs?.aisleAccessFactor,
        palletGap: fs?.palletGap,
        internalAisleWidth: fs?.internalAisleWidth,
        rowsPerBlock: fs?.rowsPerBlock,
        aisleOrientation: fs?.aisleOrientation,
        polygonPoints: isPoly ? obj.polygonPoints : undefined,
      });

      const layers = Math.max(1, Math.min(8, Math.round(fs?.stackLayers || 2)));
      const totalRenderSlots = plan.slots.length * layers;
      const safeTotalPP = Math.max(1, occ.totalPP);
      const clampedOcc = Math.max(0, Math.min(safeTotalPP, occ.occupiedPP));

      let occupiedRenderSlots = 0;
      if (clampedOcc > 0 && totalRenderSlots > 0) {
        if (clampedOcc >= safeTotalPP) {
          occupiedRenderSlots = totalRenderSlots;
        } else if (safeTotalPP === totalRenderSlots) {
          occupiedRenderSlots = clampedOcc;
        } else {
          occupiedRenderSlots = Math.min(
            totalRenderSlots,
            Math.max(1, Math.round((clampedOcc / safeTotalPP) * totalRenderSlots))
          );
        }
      }

      const occupiedFootprintCount = Math.min(plan.slots.length, Math.ceil(occupiedRenderSlots / layers));
      const occupiedSlots = plan.slots.slice(0, occupiedFootprintCount);
      const availableSlots = plan.slots.slice(occupiedFootprintCount);

      const occOuterPath = buildRectSlotsSvgPath(occupiedSlots, 0.02);
      const availOuterPath = buildRectSlotsSvgPath(availableSlots, 0.02);
      const availInnerPath = buildRectSlotsSvgPath(availableSlots, 0.12);

      const occClipId = `${idPrefix}fs-occ-clip-${safeId}`;
      const polyClipId = `${idPrefix}fs-poly-clip-${safeId}`;
      const L = Math.max(0.2, obj.length);
      const W = Math.max(0.2, obj.width);

      const polyMidX = (minX + maxX) / 2;
      const polyMidY = (minY + maxY) / 2;
      const renderPolyAisleBands = () => {
        if (!isPoly || plan.aisleBands.length === 0) return null;
        return plan.aisleBands.map((band, idx) =>
          plan.aisleOrientation === 'vertical' ? (
            <g key={`poly-fs-aisle-v-${idx}`} data-testid="fs-internal-aisle-2d">
              <rect
                x={polyMidX + band.centerOffset - band.width / 2}
                y={minY}
                width={band.width}
                height={polySpanY}
                fill="#dbe3ec"
                fillOpacity={0.94}
              />
              <line
                x1={polyMidX + band.centerOffset - band.width / 2 + 0.06}
                y1={minY}
                x2={polyMidX + band.centerOffset - band.width / 2 + 0.06}
                y2={maxY}
                stroke="#eab308"
                strokeWidth={0.09}
              />
              <line
                x1={polyMidX + band.centerOffset + band.width / 2 - 0.06}
                y1={minY}
                x2={polyMidX + band.centerOffset + band.width / 2 - 0.06}
                y2={maxY}
                stroke="#eab308"
                strokeWidth={0.09}
              />
              <line
                x1={polyMidX + band.centerOffset}
                y1={minY}
                x2={polyMidX + band.centerOffset}
                y2={maxY}
                stroke="#f59e0b"
                strokeWidth={0.07}
                strokeDasharray="0.7 0.5"
              />
            </g>
          ) : (
            <g key={`poly-fs-aisle-h-${idx}`} data-testid="fs-internal-aisle-2d">
              <rect
                x={minX}
                y={polyMidY + band.centerOffset - band.width / 2}
                width={polySpanX}
                height={band.width}
                fill="#dbe3ec"
                fillOpacity={0.94}
              />
              <line
                x1={minX}
                y1={polyMidY + band.centerOffset - band.width / 2 + 0.06}
                x2={maxX}
                y2={polyMidY + band.centerOffset - band.width / 2 + 0.06}
                stroke="#eab308"
                strokeWidth={0.09}
              />
              <line
                x1={minX}
                y1={polyMidY + band.centerOffset + band.width / 2 - 0.06}
                x2={maxX}
                y2={polyMidY + band.centerOffset + band.width / 2 - 0.06}
                stroke="#eab308"
                strokeWidth={0.09}
              />
              <line
                x1={minX}
                y1={polyMidY + band.centerOffset}
                x2={maxX}
                y2={polyMidY + band.centerOffset}
                stroke="#f59e0b"
                strokeWidth={0.07}
                strokeDasharray="0.7 0.5"
              />
            </g>
          )
        );
      };

      const slotLayersSvg = (
        <>
          {availOuterPath && (
            <>
              <path
                d={availOuterPath}
                fill="#dcfce7"
                stroke="#22c55e"
                strokeWidth={0.055}
              />
              <path
                d={availInnerPath}
                fill="none"
                stroke="#4ade80"
                strokeWidth={0.025}
                opacity={0.75}
              />
            </>
          )}
          {occOuterPath && (
            <>
              <defs>
                <clipPath id={occClipId}>
                  <path d={occOuterPath} />
                </clipPath>
              </defs>
              <path d={occOuterPath} fill={cargoAccent} fillOpacity={0.22} />
              <rect
                x={plan.isWorldSpace ? minX : -L / 2}
                y={plan.isWorldSpace ? minY : -W / 2}
                width={plan.isWorldSpace ? polySpanX : L}
                height={plan.isWorldSpace ? polySpanY : W}
                fill={`url(#${idPrefix}${cargoPat})`}
                fillOpacity={patternOpacity}
                clipPath={`url(#${occClipId})`}
              />
              <path d={occOuterPath} fill="none" stroke="#92400e" strokeWidth={0.05} opacity={0.85} />
            </>
          )}
        </>
      );

      if (plan.isWorldSpace) {
        return (
          <g
            pointerEvents="none"
            data-testid="fs-exact-slots-2d"
            data-slot-count={plan.slots.length}
            data-occupied-slots={occupiedSlots.length}
            data-available-slots={availableSlots.length}
          >
            <defs>
              <clipPath id={polyClipId}>
                <polygon points={polyPointsStr} />
              </clipPath>
            </defs>
            <g clipPath={`url(#${polyClipId})`}>
              <polygon
                points={polyPointsStr}
                fill={occupiedSlots.length === 0 ? '#f0fdf4' : '#f8fafc'}
                fillOpacity={0.92}
              />
              {slotLayersSvg}
              {renderPolyAisleBands()}
            </g>
          </g>
        );
      }

      return (
        <g
          transform={`translate(${obj.x}, ${obj.y}) rotate(${obj.rotation})`}
          pointerEvents="none"
          data-testid="fs-exact-slots-2d"
          data-slot-count={plan.slots.length}
          data-occupied-slots={occupiedSlots.length}
          data-available-slots={availableSlots.length}
        >
          <rect
            x={-L / 2}
            y={-W / 2}
            width={L}
            height={W}
            fill={occupiedSlots.length === 0 ? '#f0fdf4' : '#f8fafc'}
            fillOpacity={0.92}
          />
          {slotLayersSvg}
        </g>
      );
    }

    // Nestainer: exact 1:1 cage grid matching Nestainer3D
    const nestPlan = computeNestainerFootprintPlan({
      length: obj.length,
      width: obj.width,
      polygonPoints: isPoly ? obj.polygonPoints : undefined,
    });
    const layers = Math.max(1, Math.min(4, obj.properties.nestainer?.stackHeight || 3));
    const totalNestSlots = nestPlan.cells.length * layers;
    const safeTotalPP = Math.max(1, occ.totalPP);
    const clampedOcc = Math.max(0, Math.min(safeTotalPP, occ.occupiedPP));
    const occNestSlots =
      clampedOcc >= safeTotalPP
        ? totalNestSlots
        : safeTotalPP === totalNestSlots
          ? clampedOcc
          : clampedOcc > 0
            ? Math.min(totalNestSlots, Math.max(1, Math.round((clampedOcc / safeTotalPP) * totalNestSlots)))
            : 0;
    const occCellCount = Math.min(nestPlan.cells.length, Math.ceil(occNestSlots / layers));
    const occCells = nestPlan.cells.slice(0, occCellCount);
    const availCells = nestPlan.cells.slice(occCellCount);

    const occCellPath = buildRectSlotsSvgPath(occCells, 0.03);
    const availCellPath = buildRectSlotsSvgPath(availCells, 0.03);
    const allFramePath = buildRectSlotsSvgPath(nestPlan.cells, 0);
    const nestClipId = `${idPrefix}nest-occ-clip-${safeId}`;
    const L = Math.max(0.2, obj.length);
    const W = Math.max(0.2, obj.width);

    const nestContent = (
      <>
        {availCellPath && (
          <path d={availCellPath} fill="#dcfce7" stroke="#22c55e" strokeWidth={0.055} />
        )}
        {occCellPath && (
          <>
            <defs>
              <clipPath id={nestClipId}>
                <path d={occCellPath} />
              </clipPath>
            </defs>
            <path d={occCellPath} fill={cargoAccent} fillOpacity={0.26} />
            <rect
              x={nestPlan.isWorldSpace ? minX : -L / 2}
              y={nestPlan.isWorldSpace ? minY : -W / 2}
              width={nestPlan.isWorldSpace ? polySpanX : L}
              height={nestPlan.isWorldSpace ? polySpanY : W}
              fill={`url(#${idPrefix}${cargoPat})`}
              fillOpacity={patternOpacity}
              clipPath={`url(#${nestClipId})`}
            />
          </>
        )}
        {allFramePath && (
          <path d={allFramePath} fill="none" stroke="#0369a1" strokeWidth={0.07} />
        )}
      </>
    );

    if (nestPlan.isWorldSpace) {
      return (
        <g pointerEvents="none" data-testid="nestainer-exact-slots-2d" data-slot-count={nestPlan.cells.length}>
          {nestContent}
        </g>
      );
    }

    return (
      <g
        transform={`translate(${obj.x}, ${obj.y}) rotate(${obj.rotation})`}
        pointerEvents="none"
        data-testid="nestainer-exact-slots-2d"
        data-slot-count={nestPlan.cells.length}
      >
        {nestContent}
      </g>
    );
  }
);

StorageOccupancyFill2D.displayName = 'StorageOccupancyFill2D';

