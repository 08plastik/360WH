import * as THREE from 'three';
import { computeFloorStackFootprintPlan } from '../../engine/capacity';
import { Point2D } from '../../types/warehouse';

export interface Warehouse3DTextures {
  concreteMap: THREE.CanvasTexture;
  concreteBump: THREE.CanvasTexture;
  wallCladdingMap: THREE.CanvasTexture;
  woodPalletMap: THREE.CanvasTexture;
  cardboardMap: THREE.CanvasTexture;
  polyboxMap: THREE.CanvasTexture;
  resinBagMap: THREE.CanvasTexture;
  crateMap: THREE.CanvasTexture;
  availableSlotMap: THREE.CanvasTexture;
  shutterMap: THREE.CanvasTexture;
  aisleLaneMap: THREE.CanvasTexture;
  pedestrianMap: THREE.CanvasTexture;
  stagingBayMap: THREE.CanvasTexture;
  mezzanineDeckMap: THREE.CanvasTexture;
  officeFacadeMap: THREE.CanvasTexture;
  hazardStripeMap: THREE.CanvasTexture;
}

let cachedTextures: Warehouse3DTextures | null = null;
let clockDeprecationFiltered = false;

/**
 * @react-three/fiber v9 internally constructs THREE.Clock even on three@0.187+ where Clock logs a deprecation warning.
 * Filters ONLY that exact upstream library mismatch string while letting all other warnings pass through untouched.
 */
export function suppressUpstreamR3FClockWarning(): void {
  if (clockDeprecationFiltered || typeof console === 'undefined') return;
  clockDeprecationFiltered = true;
  const origWarn = console.warn.bind(console);
  console.warn = (...args: unknown[]) => {
    if (
      typeof args[0] === 'string' &&
      args[0].includes('THREE.Clock: This module has been deprecated')
    ) {
      return;
    }
    origWarn(...args);
  };
}

function finalizeColorTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  anisotropy = 4
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createConcreteTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  if (ctx && bCtx) {
    ctx.fillStyle = '#d3d9e0';
    ctx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);

    for (let i = 0; i < 420; i++) {
      const x = (i * 73) % size;
      const y = (i * 137 + Math.floor(i / 7) * 19) % size;
      const r = 1 + (i % 3);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(148,163,184,0.14)' : 'rgba(255,255,255,0.16)';
      ctx.fillRect(x, y, r * 2, r);
      bCtx.fillStyle = i % 2 === 0 ? '#747474' : '#8c8c8c';
      bCtx.fillRect(x, y, r, r);
    }

    ctx.strokeStyle = 'rgba(100,116,139,0.34)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, size - 2, size - 2);
    ctx.strokeStyle = 'rgba(100,116,139,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.stroke();

    bCtx.strokeStyle = '#404040';
    bCtx.lineWidth = 2;
    bCtx.strokeRect(1, 1, size - 2, size - 2);
  }

  const map = finalizeColorTexture(colorCanvas, 12, 12, anisotropy);
  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(12, 12);
  bump.needsUpdate = true;

  return { map, bump };
}

function createWallCladdingTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#e5ebf2';
    ctx.fillRect(0, 0, 256, 256);

    for (let x = 0; x < 256; x += 16) {
      ctx.fillStyle = 'rgba(148,163,184,0.16)';
      ctx.fillRect(x, 0, 5, 192);
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(x + 5, 0, 3, 192);
    }

    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(0, 24, 256, 28);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 24, 256, 28);
    for (let x = 0; x < 256; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 24);
      ctx.lineTo(x, 52);
      ctx.stroke();
    }

    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 192, 256, 64);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(0, 190, 256, 4);

    ctx.fillStyle = '#eab308';
    ctx.fillRect(0, 246, 256, 10);
  }
  return finalizeColorTexture(canvas, 6, 1, anisotropy);
}

function createWoodPalletTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#b98952';
    ctx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 22) {
      ctx.fillStyle = y % 44 === 0 ? '#c89b64' : '#ae7d47';
      ctx.fillRect(0, y, 128, 18);
      ctx.fillStyle = '#6d4720';
      ctx.fillRect(0, y + 18, 128, 4);
    }
    ctx.strokeStyle = 'rgba(92,58,25,0.22)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 28; i++) {
      const y = (i * 19) % 128;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(128, y + ((i % 3) - 1) * 3);
      ctx.stroke();
    }
  }
  return finalizeColorTexture(canvas, 1, 1, anisotropy);
}

function createCardboardTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#cfa776';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = 'rgba(138,96,50,0.12)';
    for (let y = 0; y < 128; y += 6) {
      ctx.fillRect(0, y, 128, 2);
    }
    ctx.strokeStyle = '#9a6f3f';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, 124, 124);
    ctx.fillStyle = 'rgba(217,196,158,0.8)';
    ctx.fillRect(0, 58, 128, 12);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(14, 16, 36, 22);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(18, 21, 24, 3);
    ctx.fillRect(18, 27, 28, 2);
    ctx.fillRect(18, 32, 18, 2);
  }
  return finalizeColorTexture(canvas, 1, 1, anisotropy);
}

function createResinBagTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Off-white woven polypropylene sack / FIBC resin jumbo bag
    ctx.fillStyle = '#f4f6f8';
    ctx.fillRect(0, 0, 128, 128);

    // Horizontal stacked sack seams / bulges
    for (let y = 0; y < 128; y += 32) {
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(0, y, 128, 5);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(0, y + 29, 128, 3);
    }

    // Subtle woven fabric cross-hatch
    ctx.strokeStyle = 'rgba(148,163,184,0.22)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 128; i += 8) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 128);
      ctx.moveTo(0, i);
      ctx.lineTo(128, i);
      ctx.stroke();
    }

    // Blue lifting strap stripes on sides
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(8, 0, 9, 128);
    ctx.fillRect(111, 0, 9, 128);

    // Industrial resin grade badge in center
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2;
    ctx.fillRect(36, 40, 56, 36);
    ctx.strokeRect(36, 40, 56, 36);
    ctx.fillStyle = '#0369a1';
    ctx.fillRect(43, 49, 42, 6);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(43, 60, 32, 4);
    ctx.fillRect(43, 67, 24, 3);
  }
  return finalizeColorTexture(canvas, 1, 1, anisotropy);
}

function createCrateTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Vented industrial plastic storage crate
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(0, 0, 128, 128);
    // Horizontal molded structural ribs
    ctx.fillStyle = '#2563eb';
    for (let y = 0; y < 128; y += 42) {
      ctx.fillRect(4, y + 3, 120, 36);
      ctx.strokeStyle = '#1e3a8a';
      ctx.lineWidth = 3;
      ctx.strokeRect(4, y + 3, 120, 36);
      // Ventilation slots
      ctx.fillStyle = '#172554';
      for (let x = 14; x < 114; x += 14) {
        ctx.fillRect(x, y + 14, 7, 15);
      }
      ctx.fillStyle = '#2563eb';
    }
    // White label pocket
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(46, 12, 36, 14);
  }
  return finalizeColorTexture(canvas, 1, 1, anisotropy);
}

function createPolyboxTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Heavy-duty collapsible industrial polypropylene pallet container (Polybox)
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, 128, 128);

    // Outer molded structural frame border
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 122, 122);

    // Vertical structural reinforcement ribs
    for (let x = 18; x <= 110; x += 18) {
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(x, 12, 4, 104);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(x + 4, 12, 2, 104);
    }

    // Horizontal collapsible drop-door fold hinge seam across mid-wall
    ctx.fillStyle = '#64748b';
    ctx.fillRect(6, 56, 116, 5);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(6, 61, 116, 2);

    // Reinforced dark-slate top collar & bottom wall rim
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 0, 128, 11);
    ctx.fillRect(0, 118, 128, 10);

    // Blue ergonomic drop-door slide latches on top edge
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(20, 14, 18, 11);
    ctx.fillRect(90, 14, 18, 11);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(23, 17, 12, 4);
    ctx.fillRect(93, 17, 12, 4);

    // White industrial barcode card holder pocket
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.fillRect(46, 22, 36, 22);
    ctx.strokeRect(46, 22, 36, 22);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(50, 27, 26, 3);
    ctx.fillRect(50, 33, 20, 2);
    ctx.fillRect(50, 38, 28, 2);
  }
  return finalizeColorTexture(canvas, 1, 1, anisotropy);
}

function createAvailableSlotTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // High-contrast emerald green empty available slot box ("kotak hijau")
    ctx.fillStyle = '#86efac';
    ctx.fillRect(0, 0, 128, 128);
    // Bold forest-emerald frame
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 114, 114);
    // Crisp inner dashed pallet outline
    ctx.strokeStyle = '#166534';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 8]);
    ctx.strokeRect(24, 24, 80, 80);
  }
  return finalizeColorTexture(canvas, 1, 1, anisotropy);
}

function createShutterTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 112; y += 14) {
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(0, y, 128, 6);
      ctx.fillStyle = '#475569';
      ctx.fillRect(0, y + 11, 128, 3);
    }
    // Bottom high-visibility safety yellow-black rubber seal bar
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 110, 128, 18);
    ctx.fillStyle = '#1e293b';
    for (let x = 0; x < 128; x += 24) {
      ctx.fillRect(x, 110, 10, 18);
    }
  }
  return finalizeColorTexture(canvas, 1, 1, anisotropy);
}

function createAisleLaneTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#64748b';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = 'rgba(148,163,184,0.18)';
    ctx.fillRect(0, 32, 256, 192);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 8, 256, 12);
    ctx.fillRect(0, 236, 256, 12);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(24, 123, 84, 10);
    ctx.fillRect(148, 123, 84, 10);
  }
  return finalizeColorTexture(canvas, 3, 1, anisotropy);
}

function createPedestrianTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#16a34a';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 6, 256, 8);
    ctx.fillRect(0, 114, 256, 8);
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    for (let x = 16; x < 256; x += 64) {
      ctx.fillRect(x, 26, 26, 76);
    }
  }
  return finalizeColorTexture(canvas, 4, 1, anisotropy);
}

function createStagingBayTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 242, 242);
    ctx.strokeStyle = 'rgba(51,65,85,0.35)';
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 10]);
    for (let x = 64; x < 256; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 20);
      ctx.lineTo(x, 236);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(20, 128);
    ctx.lineTo(236, 128);
    ctx.stroke();
  }
  return finalizeColorTexture(canvas, 1, 1, anisotropy);
}

function createMezzanineDeckTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = 'rgba(241,245,249,0.28)';
    ctx.lineWidth = 2;
    for (let i = -128; i < 256; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 128, 128);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(30,41,59,0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 126, 126);
  }
  return finalizeColorTexture(canvas, 4, 4, anisotropy);
}

function createOfficeFacadeTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 0, 256, 16);
    ctx.fillRect(0, 114, 256, 14);
    const grad = ctx.createLinearGradient(0, 28, 0, 82);
    grad.addColorStop(0, '#38bdf8');
    grad.addColorStop(0.5, '#0284c7');
    grad.addColorStop(1, '#1e3a5f');
    ctx.fillStyle = grad;
    ctx.fillRect(10, 28, 236, 54);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 28, 236, 54);
    for (let x = 68; x < 240; x += 59) {
      ctx.beginPath();
      ctx.moveTo(x, 28);
      ctx.lineTo(x, 82);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.moveTo(22, 30);
    ctx.lineTo(54, 30);
    ctx.lineTo(36, 80);
    ctx.lineTo(14, 80);
    ctx.closePath();
    ctx.fill();
  }
  return finalizeColorTexture(canvas, 2, 1, anisotropy);
}

function createHazardStripeTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#1e293b';
    for (let i = -128; i < 256; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 16, 0);
      ctx.lineTo(i + 144, 128);
      ctx.lineTo(i + 128, 128);
      ctx.closePath();
      ctx.fill();
    }
  }
  return finalizeColorTexture(canvas, 2, 1, anisotropy);
}

export function getWarehouse3DTextures(maxAnisotropy = 4): Warehouse3DTextures {
  if (cachedTextures) return cachedTextures;
  const aniso = Math.max(1, Math.min(8, maxAnisotropy));
  const concrete = createConcreteTextures(aniso);
  cachedTextures = {
    concreteMap: concrete.map,
    concreteBump: concrete.bump,
    wallCladdingMap: createWallCladdingTexture(aniso),
    woodPalletMap: createWoodPalletTexture(aniso),
    cardboardMap: createCardboardTexture(aniso),
    polyboxMap: createPolyboxTexture(aniso),
    resinBagMap: createResinBagTexture(aniso),
    crateMap: createCrateTexture(aniso),
    availableSlotMap: createAvailableSlotTexture(aniso),
    shutterMap: createShutterTexture(aniso),
    aisleLaneMap: createAisleLaneTexture(aniso),
    pedestrianMap: createPedestrianTexture(aniso),
    stagingBayMap: createStagingBayTexture(aniso),
    mezzanineDeckMap: createMezzanineDeckTexture(aniso),
    officeFacadeMap: createOfficeFacadeTexture(aniso),
    hazardStripeMap: createHazardStripeTexture(aniso),
  };
  return cachedTextures;
}

// Shared unit geometries reused across InstancedMeshes for minimal memory & draw calls
export const UNIT_BOX_GEO = new THREE.BoxGeometry(1, 1, 1);
export const UNIT_CYL_GEO = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);
export const UNIT_HORIZ_CYL_GEO = (() => {
  const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 16);
  g.rotateZ(Math.PI / 2);
  return g;
})();

// --- Pure Geometry & Occupancy Helpers (Unit Tested) ---

export function pointInPolygon2D(px: number, py: number, polygon: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0];
    const yi = polygon[i][1];
    const xj = polygon[j][0];
    const yj = polygon[j][1];
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export interface PalletStackInstance {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  isPalletBase: boolean;
  tintVariant: number;
}

export interface AvailablePadInstance {
  x: number;
  y: number;
  z: number;
  sx: number;
  sz: number;
}

export interface InternalAisleStrip3D {
  x: number;
  z: number;
  sx: number;
  sz: number;
}

/**
 * Computes exact occupied cargo instances, green available slot boxes, AND internal MHE aisle strips
 * for Floor Stacking. Supports BOTH rectangular AND custom polygon footprints, and both
 * `ratio` and `aisle_layout` (exact Pallet Gap + Internal Aisle between blocks) modes.
 * Strictly honors actual occupiedPP vs totalPP: when occupiedPP === 0, zero cargo is placed and
 * all slots appear cleanly as green available boxes.
 */
export function computeFloorStackLayout3D(params: {
  length: number;
  width: number;
  height: number;
  stackLayers: number;
  palletLength?: number;
  palletWidth?: number;
  totalPP: number;
  occupiedPP: number;
  polygonPoints?: Point2D[];
  maxFootprintSlots?: number;
  aisleMode?: 'ratio' | 'aisle_layout';
  aisleAccessFactor?: number;
  palletGap?: number;
  internalAisleWidth?: number;
  rowsPerBlock?: number;
  aisleOrientation?: 'horizontal' | 'vertical';
}): {
  pallets: PalletStackInstance[];
  cargos: PalletStackInstance[];
  availablePads: AvailablePadInstance[];
  internalAisles: InternalAisleStrip3D[];
  isWorldSpace: boolean;
} {
  const layers = Math.max(1, Math.min(8, Math.round(params.stackLayers || 2)));
  const effPalletL = Math.max(0.4, params.palletLength || 1.2);
  const effPalletW = Math.max(0.4, params.palletWidth || 1.0);
  const maxFootprintSlots = params.maxFootprintSlots ?? 4000;

  const isPoly = Boolean(params.polygonPoints && params.polygonPoints.length >= 3);
  const sharedPlan = computeFloorStackFootprintPlan({
    length: params.length,
    width: params.width,
    palletLength: effPalletL,
    palletWidth: effPalletW,
    aisleMode: params.aisleMode,
    aisleAccessFactor: params.aisleAccessFactor,
    palletGap: params.palletGap,
    internalAisleWidth: params.internalAisleWidth,
    rowsPerBlock: params.rowsPerBlock,
    aisleOrientation: params.aisleOrientation,
    polygonPoints: isPoly ? params.polygonPoints : undefined,
    maxFootprintSlots,
  });

  const footprintSlots = sharedPlan.slots.map((s) => ({
    x: s.x,
    z: s.y,
    sx: s.sx,
    sz: s.sy,
    seed: s.seed,
  }));

  const internalAisles: InternalAisleStrip3D[] = [];
  if (sharedPlan.aisleBands.length > 0) {
    if (isPoly && params.polygonPoints) {
      for (const band of sharedPlan.aisleBands) {
        if (sharedPlan.aisleOrientation === 'vertical') {
          const wx = sharedPlan.centerX + band.centerOffset;
          if (pointInPolygon2D(wx, sharedPlan.centerY, params.polygonPoints)) {
            internalAisles.push({
              x: wx,
              z: sharedPlan.centerY,
              sx: band.width,
              sz: sharedPlan.spanY * 0.96,
            });
          }
        } else {
          const wy = sharedPlan.centerY + band.centerOffset;
          if (pointInPolygon2D(sharedPlan.centerX, wy, params.polygonPoints)) {
            internalAisles.push({
              x: sharedPlan.centerX,
              z: wy,
              sx: sharedPlan.spanX * 0.96,
              sz: band.width,
            });
          }
        }
      }
    } else {
      for (const band of sharedPlan.aisleBands) {
        if (sharedPlan.aisleOrientation === 'vertical') {
          internalAisles.push({ x: band.centerOffset, z: 0, sx: band.width, sz: sharedPlan.spanY });
        } else {
          internalAisles.push({ x: 0, z: band.centerOffset, sx: sharedPlan.spanX, sz: band.width });
        }
      }
    }
  }

  const totalRenderSlots = footprintSlots.length * layers;
  const safeTotalPP = Math.max(1, Math.round(params.totalPP || 0));
  const clampedOcc = Math.max(0, Math.min(safeTotalPP, Math.round(params.occupiedPP || 0)));

  let occupiedRenderSlots = 0;
  if (clampedOcc > 0 && totalRenderSlots > 0) {
    if (clampedOcc >= safeTotalPP) {
      occupiedRenderSlots = totalRenderSlots;
    } else if (safeTotalPP === totalRenderSlots) {
      occupiedRenderSlots = clampedOcc;
    } else {
      const ratio = clampedOcc / safeTotalPP;
      occupiedRenderSlots = Math.min(totalRenderSlots, Math.max(1, Math.round(ratio * totalRenderSlots)));
    }
  }

  const effectiveH = Math.max(1.0, params.height || layers * 1.4);
  const layerTotalH = Math.max(0.65, Math.min(1.65, effectiveH / layers));
  const palletDeckH = Math.min(0.15, layerTotalH * 0.14);
  const cargoH = Math.max(0.38, layerTotalH - palletDeckH - 0.04);

  const pallets: PalletStackInstance[] = [];
  const cargos: PalletStackInstance[] = [];
  const availablePads: AvailablePadInstance[] = [];

  for (let s = 0; s < footprintSlots.length; s++) {
    const slot = footprintSlots[s];
    const layersInThisStack = Math.max(0, Math.min(layers, occupiedRenderSlots - s * layers));

    if (layersInThisStack === 0) {
      // Unoccupied slot -> crisp green available box on the floor
      availablePads.push({
        x: slot.x,
        y: 0.038,
        z: slot.z,
        sx: slot.sx,
        sz: slot.sz,
      });
    } else {
      for (let lv = 0; lv < layersInThisStack; lv++) {
        const baseY = 0.03 + lv * layerTotalH;
        pallets.push({
          x: slot.x,
          y: baseY + palletDeckH / 2,
          z: slot.z,
          sx: slot.sx,
          sy: palletDeckH,
          sz: slot.sz,
          isPalletBase: true,
          tintVariant: (slot.seed + lv) % 3,
        });
        cargos.push({
          x: slot.x,
          y: baseY + palletDeckH + cargoH / 2,
          z: slot.z,
          sx: slot.sx * 0.985,
          sy: cargoH,
          sz: slot.sz * 0.985,
          isPalletBase: false,
          tintVariant: (slot.seed + lv) % 4,
        });
      }
    }
  }

  return { pallets, cargos, availablePads, internalAisles, isWorldSpace: isPoly };
}

/**
 * Legacy-compatible helper delegating to computeFloorStackLayout3D.
 */
export function computeFloorStackInstances(
  length: number,
  width: number,
  height: number,
  stackLayers: number,
  palletL = 1.2,
  palletW = 1.0,
  occupiedRatio = 0.85,
  maxColumns = 160
): { pallets: PalletStackInstance[]; cartons: PalletStackInstance[] } {
  const approxCols = Math.max(1, Math.floor((length - 0.16) / (palletL + 0.14)));
  const approxRows = Math.max(1, Math.floor((width - 0.16) / (palletW + 0.14)));
  const totalPP = approxCols * approxRows * Math.max(1, Math.round(stackLayers || 2));
  const occupiedPP = Math.round(totalPP * Math.max(0, Math.min(1, occupiedRatio)));
  const res = computeFloorStackLayout3D({
    length,
    width,
    height,
    stackLayers,
    palletLength: palletL,
    palletWidth: palletW,
    totalPP,
    occupiedPP,
    maxFootprintSlots: maxColumns,
  });
  return { pallets: res.pallets, cartons: res.cargos };
}

export type SlotOccupancyState = 'occupied' | 'reserved' | 'available';

/**
 * Exact slot state mapper for SPR Racks (occupied -> reserved -> available).
 * Guarantees 100% full occupiedPP === totalPP renders 100% of visual slots occupied,
 * scales proportionally whenever renderSlotCount differs from totalPP, and places
 * zero fake boxes when occupiedPP === 0.
 */
export function computeSprRackSlotStates(
  renderSlotCount: number,
  totalPP: number,
  occupiedPP: number,
  reservedPP = 0
): SlotOccupancyState[] {
  if (renderSlotCount <= 0) return [];
  const safeTotal = Math.max(1, Math.round(totalPP || 0));
  const clampedOcc = Math.max(0, Math.min(safeTotal, Math.round(occupiedPP || 0)));
  const clampedRes = Math.max(0, Math.min(safeTotal - clampedOcc, Math.round(reservedPP || 0)));

  let occCount = 0;
  let resCount = 0;
  if (clampedOcc >= safeTotal) {
    occCount = renderSlotCount;
    resCount = 0;
  } else if (safeTotal === renderSlotCount) {
    occCount = clampedOcc;
    resCount = clampedRes;
  } else {
    occCount =
      clampedOcc > 0
        ? Math.min(renderSlotCount, Math.max(1, Math.round((clampedOcc / safeTotal) * renderSlotCount)))
        : 0;
    resCount =
      clampedRes > 0
        ? Math.min(renderSlotCount - occCount, Math.max(1, Math.round((clampedRes / safeTotal) * renderSlotCount)))
        : 0;
  }

  const states: SlotOccupancyState[] = new Array(renderSlotCount);
  for (let i = 0; i < renderSlotCount; i++) {
    if (i < occCount) states[i] = 'occupied';
    else if (i < occCount + resCount) states[i] = 'reserved';
    else states[i] = 'available';
  }
  return states;
}

export interface SprPalletBoxSize {
  palletW: number;
  palletD: number;
  palletDeckH: number;
  boxW: number;
  boxD: number;
  boxH: number;
}

/**
 * Computes exact 1-Pallet = 1-Box dimensions for SPR Rack positions so each single master box
 * cleanly matches the configured pallet footprint (default 1.2m × 1.0m, clamped safely inside bay slot).
 */
export function computeSprPalletBoxSize(params: {
  slotWidth: number;
  maxDepth: number;
  levelHeight: number;
  palletLength?: number;
  palletWidth?: number;
  hasWoodPallet: boolean;
}): SprPalletBoxSize {
  const safeSlotW = Math.max(0.55, params.slotWidth - 0.08);
  const safeMaxD = Math.max(0.55, params.maxDepth);
  const reqL = params.palletLength && params.palletLength > 0 ? params.palletLength : 1.2;
  const reqW = params.palletWidth && params.palletWidth > 0 ? params.palletWidth : 1.0;

  const palletW = Number(Math.max(0.45, Math.min(safeSlotW, reqL)).toFixed(4));
  const palletD = Number(Math.max(0.5, Math.min(safeMaxD, reqW)).toFixed(4));
  const palletDeckH = params.hasWoodPallet ? 0.14 : 0;
  const boxW = Number((palletW * 0.985).toFixed(4));
  const boxD = Number((palletD * 0.985).toFixed(4));
  const boxH = Number(Math.max(0.52, Math.min(1.25, params.levelHeight - palletDeckH - 0.22)).toFixed(4));

  return { palletW, palletD, palletDeckH, boxW, boxD, boxH };
}

export interface SubCartonBoxSpec {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  tintVariant: number;
}

/**
 * Subdivides a single pallet load volume into a neat multi-box stack of small corrugated cartons
 * (2×2×2 = 8 small boxes by default, or 2×2×1 = 4 when height is low or capped for very large layouts).
 * Every sub-box stays strictly within the parent pallet footprint without overlap.
 */
export function computeSmallCartonSubBoxes(
  slot: { x: number; y: number; z: number; sx: number; sy: number; sz: number; tintVariant: number },
  maxSubPerPallet = 8
): SubCartonBoxSpec[] {
  const cols = slot.sx >= 0.55 ? 2 : 1;
  const rows = slot.sz >= 0.55 ? 2 : 1;
  const layers = maxSubPerPallet >= cols * rows * 2 && slot.sy >= 0.45 ? 2 : 1;

  const gapX = cols > 1 ? Math.min(0.036, slot.sx * 0.04) : 0;
  const gapZ = rows > 1 ? Math.min(0.036, slot.sz * 0.04) : 0;
  const gapY = layers > 1 ? Math.min(0.02, slot.sy * 0.03) : 0;

  const subW = Math.max(0.14, (slot.sx - gapX * (cols - 1)) / cols);
  const subD = Math.max(0.14, (slot.sz - gapZ * (rows - 1)) / rows);
  const subH = Math.max(0.14, (slot.sy - gapY * (layers - 1)) / layers);

  const startX = slot.x - slot.sx / 2 + subW / 2;
  const startZ = slot.z - slot.sz / 2 + subD / 2;
  const startY = slot.y - slot.sy / 2 + subH / 2;

  const out: SubCartonBoxSpec[] = [];
  for (let iy = 0; iy < layers; iy++) {
    for (let ix = 0; ix < cols; ix++) {
      for (let iz = 0; iz < rows; iz++) {
        out.push({
          x: startX + ix * (subW + gapX),
          y: startY + iy * (subH + gapY),
          z: startZ + iz * (subD + gapZ),
          sx: subW,
          sy: subH,
          sz: subD,
          tintVariant: (slot.tintVariant + ix + iz * 2 + iy) % 4,
        });
      }
    }
  }
  return out;
}

// --- Automatic Wall Cutout Geometry for Doors & Rolling Doors ---

export interface DoorCutoutCandidate {
  x: number;
  y: number;
  z?: number;
  length: number;
  width: number;
  height: number;
  rotation: number;
  objectType: string;
}

export interface WallDoorOpening {
  tStart: number;
  tEnd: number;
  openingHeight: number;
}

export interface WallSubPanel {
  tCenter: number;
  length: number;
  yBottom: number;
  height: number;
  isHeader: boolean;
}

/**
 * Projects doors & loading rolling doors near a wall edge onto the wall's 1D axis [0, segLength].
 * Automatically opens doorways cleanly regardless of wall orientation (horizontal, vertical, angled).
 */
export function computeWallOpeningsForSegment(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  doors: DoorCutoutCandidate[],
  maxPerpDistance = 1.8
): WallDoorOpening[] {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const segLen = Math.hypot(dx, dy);
  if (segLen < 0.2 || doors.length === 0) return [];

  const ux = dx / segLen;
  const uy = dy / segLen;
  const raw: WallDoorOpening[] = [];

  for (const d of doors) {
    if (d.objectType !== 'loading_door' && d.objectType !== 'door') continue;
    const vx = d.x - x1;
    const vy = d.y - y1;
    const proj = vx * ux + vy * uy;
    const perp = Math.abs(vx * -uy + vy * ux);
    const doorSpan = Math.max(d.length, d.width);
    const doorDepth = Math.min(d.length, d.width);

    if (perp > Math.max(maxPerpDistance, doorDepth * 0.75 + 0.8)) continue;
    if (proj < -doorSpan * 0.5 || proj > segLen + doorSpan * 0.5) continue;

    // Effective span projected along the wall axis
    const rotRad = (d.rotation * Math.PI) / 180;
    const dirX = Math.cos(rotRad);
    const dirY = Math.sin(rotRad);
    const aligned = Math.abs(dirX * ux + dirY * uy);
    const projectedHalfSpan =
      0.5 * (Math.abs(d.length * aligned) + Math.abs(d.width * Math.sqrt(Math.max(0, 1 - aligned * aligned))));
    const halfOpening = Math.max(0.45, Math.max(projectedHalfSpan, doorSpan * 0.48));

    const tStart = Math.max(0, proj - halfOpening);
    const tEnd = Math.min(segLen, proj + halfOpening);
    if (tEnd - tStart < 0.3) continue;

    const defaultH = d.objectType === 'loading_door' ? 4.2 : 2.3;
    const openingHeight = Math.max(1.8, Math.min(d.height || defaultH, d.objectType === 'loading_door' ? 5.5 : 3.2));
    raw.push({ tStart, tEnd, openingHeight });
  }

  if (raw.length === 0) return [];
  raw.sort((a, b) => a.tStart - b.tStart);

  // Merge overlapping door openings cleanly
  const merged: WallDoorOpening[] = [raw[0]];
  for (let i = 1; i < raw.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = raw[i];
    if (curr.tStart <= prev.tEnd + 0.05) {
      prev.tEnd = Math.max(prev.tEnd, curr.tEnd);
      prev.openingHeight = Math.max(prev.openingHeight, curr.openingHeight);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

/**
 * Splits a wall segment into full-height solid panels + overhead header lintels above doorways.
 */
export function buildWallPanelsWithOpenings(
  segLength: number,
  wallHeight: number,
  openings: WallDoorOpening[]
): WallSubPanel[] {
  if (segLength <= 0.05 || wallHeight <= 0.05) return [];
  if (openings.length === 0) {
    return [{ tCenter: segLength / 2, length: segLength, yBottom: 0, height: wallHeight, isHeader: false }];
  }

  const panels: WallSubPanel[] = [];
  let cursor = 0;

  for (const op of openings) {
    const start = Math.max(cursor, Math.min(segLength, op.tStart));
    const end = Math.max(start, Math.min(segLength, op.tEnd));

    if (start - cursor > 0.06) {
      panels.push({
        tCenter: (cursor + start) / 2,
        length: start - cursor,
        yBottom: 0,
        height: wallHeight,
        isHeader: false,
      });
    }

    const opLen = end - start;
    const headerH = wallHeight - op.openingHeight;
    if (opLen > 0.06 && headerH > 0.12) {
      panels.push({
        tCenter: (start + end) / 2,
        length: opLen,
        yBottom: op.openingHeight,
        height: headerH,
        isHeader: true,
      });
    }

    cursor = Math.max(cursor, end);
  }

  if (segLength - cursor > 0.06) {
    panels.push({
      tCenter: (cursor + segLength) / 2,
      length: segLength - cursor,
      yBottom: 0,
      height: wallHeight,
      isHeader: false,
    });
  }

  return panels;
}

/**
 * Resolves the exact 3D deck height (m) for a Mezzanine object.
 * Prioritizes the user's configured `properties.mezzanine.frameHeight` (supporting 5m, 6m+ concrete
 * structural mezzanines even on legacy saved records whose `obj.height` was still 3.2m/3.4m),
 * and clamps only against the interactive 3D section cut height.
 */
export function resolveMezzanineDeckHeight(
  obj: { height: number; z?: number; properties?: { mezzanine?: { frameHeight?: number } } },
  sectionHeight: number
): number {
  const configured = obj.properties?.mezzanine?.frameHeight;
  const rawDeckHeight =
    typeof configured === 'number' && Number.isFinite(configured) && configured > 0
      ? configured
      : Math.max(0.5, obj.height || 3.2);
  const maxBySection = Math.max(0.1, sectionHeight - (obj.z || 0));
  return Math.min(rawDeckHeight, maxBySection);
}

// --- Unified AC Room Footprint, White Wall Cutouts & Roof Anchor Helpers ---

export interface RoomWallEdgeSegment3D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx: number;
  cz: number;
  length: number;
  angle: number;
  panels: Array<{
    localX: number;
    yCenter: number;
    length: number;
    height: number;
    isHeader: boolean;
  }>;
}

/**
 * Normalizes any room footprint (Rectangle, Polygon, or L-Shape) into a unified world-space
 * closed polygon ring so Rectangle, Polygon, and L-Shape AC Rooms share the exact same 3D model.
 */
export function getRoomFootprintPolygon(obj: {
  x: number;
  y: number;
  length: number;
  width: number;
  rotation: number;
  geometryType?: string;
  polygonPoints?: Point2D[];
}): Point2D[] {
  if (obj.geometryType === 'polygon' && obj.polygonPoints && obj.polygonPoints.length >= 3) {
    return obj.polygonPoints.map(([px, py]) => [px, py] as Point2D);
  }
  const halfL = Math.max(0.2, obj.length) / 2;
  const halfW = Math.max(0.2, obj.width) / 2;
  const rad = ((obj.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const localCorners: Point2D[] = [
    [-halfL, -halfW],
    [halfL, -halfW],
    [halfL, halfW],
    [-halfL, halfW],
  ];
  return localCorners.map(([lx, ly]) => [
    Number((obj.x + lx * cos - ly * sin).toFixed(4)),
    Number((obj.y + lx * sin + ly * cos).toFixed(4)),
  ]);
}

/**
 * Builds unified perimeter white wall panels around an AC Room (Rectangle, Polygon, or L-Shape)
 * and automatically cuts clean openings only where the user placed doors on the same elevation.
 */
export function buildAcRoomWallSegments(
  obj: {
    x: number;
    y: number;
    z?: number;
    length: number;
    width: number;
    rotation: number;
    geometryType?: string;
    polygonPoints?: Point2D[];
  },
  wallHeight: number,
  doors: DoorCutoutCandidate[] = []
): RoomWallEdgeSegment3D[] {
  const footprint = getRoomFootprintPolygon(obj);
  if (footprint.length < 3 || wallHeight <= 0.05) return [];

  const roomZ = obj.z || 0;
  const sameLevelDoors = doors.filter((d) => Math.abs((d.z ?? 0) - roomZ) <= 1.2);
  const segments: RoomWallEdgeSegment3D[] = [];

  for (let i = 0; i < footprint.length; i++) {
    const [x1, y1] = footprint[i];
    const [x2, y2] = footprint[(i + 1) % footprint.length];
    const length = Math.hypot(x2 - x1, y2 - y1);
    if (length < 0.15) continue;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const openings = computeWallOpeningsForSegment(x1, y1, x2, y2, sameLevelDoors, 1.0);
    const subPanels = buildWallPanelsWithOpenings(length, wallHeight, openings);
    segments.push({
      x1,
      y1,
      x2,
      y2,
      cx: (x1 + x2) / 2,
      cz: (y1 + y2) / 2,
      length,
      angle,
      panels: subPanels.map((sp) => ({
        localX: sp.tCenter - length / 2,
        yCenter: sp.yBottom + sp.height / 2,
        length: sp.length,
        height: sp.height,
        isHeader: sp.isHeader,
      })),
    });
  }

  return segments;
}

function distPointToSegment2D(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/**
 * Finds a guaranteed interior anchor point on a room's roof polygon (works cleanly for concave
 * L-shapes and arbitrary polygons) so rooftop HVAC condensers never overhang into empty space.
 */
export function computeInteriorRoofAnchor(polygon: Point2D[]): { x: number; y: number; clearance: number } {
  if (polygon.length < 3) return { x: 0, y: 0, clearance: 0 };

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let sumX = 0;
  let sumY = 0;
  for (const [px, py] of polygon) {
    minX = Math.min(minX, px);
    maxX = Math.max(maxX, px);
    minY = Math.min(minY, py);
    maxY = Math.max(maxY, py);
    sumX += px;
    sumY += py;
  }

  const minEdgeDist = (cx: number, cy: number): number => {
    let best = Infinity;
    for (let i = 0; i < polygon.length; i++) {
      const [x1, y1] = polygon[i];
      const [x2, y2] = polygon[(i + 1) % polygon.length];
      best = Math.min(best, distPointToSegment2D(cx, cy, x1, y1, x2, y2));
    }
    return best;
  };

  let bestX = sumX / polygon.length;
  let bestY = sumY / polygon.length;
  let bestClearance = pointInPolygon2D(bestX, bestY, polygon) ? minEdgeDist(bestX, bestY) : -1;

  // Sample a coarse 7x7 grid over the bounding box to find the widest interior roof patch
  const steps = 7;
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  for (let ix = 1; ix <= steps; ix++) {
    const gx = minX + (ix / (steps + 1)) * spanX;
    for (let iy = 1; iy <= steps; iy++) {
      const gy = minY + (iy / (steps + 1)) * spanY;
      if (!pointInPolygon2D(gx, gy, polygon)) continue;
      const d = minEdgeDist(gx, gy);
      if (d > bestClearance) {
        bestClearance = d;
        bestX = gx;
        bestY = gy;
      }
    }
  }

  return {
    x: Number(bestX.toFixed(3)),
    y: Number(bestY.toFixed(3)),
    clearance: Math.max(0, Number(bestClearance.toFixed(3))),
  };
}

/**
 * Default 3D floor visibility mode: false = Active Floor only (1-to-1 match with 2D Editor & 2D Viewer).
 * Prevents separate elevated floors (such as Mezzanine Level +3.2m) from showing ghost objects
 * when the user is inspecting or clearing the Ground Floor in 2D.
 */
export const DEFAULT_3D_MULTI_FLOOR_MODE = false;

export function resolveDisplayed3DScope<
  TFloor extends { id: string },
  TObj extends { floorId: string }
>(
  buildingFloors: TFloor[],
  activeFloor: TFloor | undefined,
  layoutObjects: TObj[],
  multiFloorMode: boolean
): { displayedFloors: TFloor[]; displayedObjects: TObj[] } {
  const displayedFloors = multiFloorMode
    ? buildingFloors
    : activeFloor
      ? [activeFloor]
      : [];
  const floorIdSet = new Set(displayedFloors.map((f) => f.id));
  const displayedObjects = layoutObjects.filter((o) => floorIdSet.has(o.floorId));
  return { displayedFloors, displayedObjects };
}


