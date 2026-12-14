import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, ThreeEvent, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Camera,
  Download,
  Eye,
  EyeOff,
  Layers,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Moon,
  Palette,
  PencilRuler,
  Sun,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { resolveScopedFloor } from '../../utils/siteSelection';
import {
  calculateFloorStackingMetrics,
  calculateNestainerMetrics,
  calculateSprRackMetrics,
  computeNestainerFootprintPlan,
} from '../../engine/capacity';
import { polygonArea } from '../../engine/geometry';
import { getStatusLabel, t } from '../../i18n/translations';
import { CargoVisualType, Floor, LayoutObject, Point2D } from '../../types/warehouse';
import {
  AvailablePadInstance,
  DEFAULT_3D_MULTI_FLOOR_MODE,
  DoorCutoutCandidate,
  UNIT_BOX_GEO,
  UNIT_CYL_GEO,
  UNIT_HORIZ_CYL_GEO,
  Warehouse3DTextures,
  buildAcRoomWallSegments,
  buildWallPanelsWithOpenings,
  computeFloorStackLayout3D,
  computeInteriorRoofAnchor,
  computeSmallCartonSubBoxes,
  computeSprPalletBoxSize,
  computeSprRackSlotStates,
  computeWallOpeningsForSegment,
  getRoomFootprintPolygon,
  getWarehouse3DTextures,
  pointInPolygon2D,
  resolveDisplayed3DScope,
  resolveMezzanineDeckHeight,
  suppressUpstreamR3FClockWarning,
} from './warehouse3dAssets';

suppressUpstreamR3FClockWarning();

type CameraPreset = 'isometric' | 'top' | 'front' | 'side' | 'walkthrough';
type VisualStyle3D = 'realistic' | 'status';
type LightingMode3D = 'day' | 'night';

const STATUS_HEX: Record<string, string> = {
  available: '#16a34a',
  occupied: '#dc2626',
  reserved: '#eab308',
  operational: '#2563eb',
  blocked: '#64748b',
  restricted: '#ea580c',
};

const CARTON_TINTS = ['#e8d4b7', '#dcc29e', '#d2b48c', '#e2cba8'];
const POLYBOX_TINTS = ['#dce4ee', '#cfd9e6', '#e2e8f0', '#cbd5e1'];
const RESIN_TINTS = ['#f8fafc', '#f1f5f9', '#e2e8f0', '#f8fafc'];
const DRUM_TINTS = ['#1d4ed8', '#0284c7', '#1e40af', '#0369a1'];
const CRATE_TINTS = ['#2563eb', '#0284c7', '#1d4ed8', '#0ea5e9'];
const COIL_TINTS = ['#cbd5e1', '#94a3b8', '#e2e8f0', '#b0bec5'];
const PALLET_TINTS = ['#d6ad78', '#c89c66', '#ba8d56'];
const TOTE_TINTS = ['#2563eb', '#3b82f6', '#475569', '#0284c7'];
const CUSTOMER_PALETTE = ['#2563eb', '#059669', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#4f46e5', '#dc2626'];

const TEMP_OBJ = new THREE.Object3D();
const TEMP_COLOR = new THREE.Color();

interface BoxInstanceSpec {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  colorHex?: string;
}

interface CargoSlotSpec {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  tintVariant: number;
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/**
 * Lightweight InstancedMesh wrapper sharing UNIT_BOX_GEO.
 * Keeps draw calls minimal (1 draw call for hundreds of uprights/beams/pallets/cartons).
 */
const InstancedBoxes: React.FC<{
  items: BoxInstanceSpec[];
  color?: string;
  map?: THREE.Texture;
  roughness?: number;
  metalness?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  transparent?: boolean;
  opacity?: number;
}> = ({
  items,
  color = '#ffffff',
  map,
  roughness = 0.65,
  metalness = 0.1,
  castShadow = false,
  receiveShadow = false,
  transparent = false,
  opacity = 1,
}) => {
  const meshRef = useRef<THREE.InstancedMesh | null>(null);
  const { invalidate } = useThree();

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || items.length === 0) return;

    let hasPerInstanceColor = false;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      TEMP_OBJ.position.set(it.x, it.y, it.z);
      TEMP_OBJ.rotation.set(0, 0, 0);
      TEMP_OBJ.scale.set(it.sx, it.sy, it.sz);
      TEMP_OBJ.updateMatrix();
      mesh.setMatrixAt(i, TEMP_OBJ.matrix);
      if (it.colorHex) {
        hasPerInstanceColor = true;
        TEMP_COLOR.set(it.colorHex);
        mesh.setColorAt(i, TEMP_COLOR);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (hasPerInstanceColor && mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
    mesh.computeBoundingSphere();
    invalidate();
  }, [items, invalidate]);

  if (items.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[UNIT_BOX_GEO, undefined, items.length]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      frustumCulled={false}
    >
      <meshStandardMaterial
        color={color}
        map={map}
        roughness={roughness}
        metalness={metalness}
        transparent={transparent}
        opacity={opacity}
      />
    </instancedMesh>
  );
};

/**
 * Lightweight InstancedMesh wrapper for cylindrical cargo (200L Drums, Steel Coils / Rolls).
 */
const InstancedGeometryItems: React.FC<{
  geometry: THREE.BufferGeometry;
  items: BoxInstanceSpec[];
  color?: string;
  roughness?: number;
  metalness?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
}> = ({
  geometry,
  items,
  color = '#ffffff',
  roughness = 0.45,
  metalness = 0.45,
  castShadow = false,
  receiveShadow = false,
}) => {
  const meshRef = useRef<THREE.InstancedMesh | null>(null);
  const { invalidate } = useThree();

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || items.length === 0) return;

    let hasPerInstanceColor = false;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      TEMP_OBJ.position.set(it.x, it.y, it.z);
      TEMP_OBJ.rotation.set(0, 0, 0);
      TEMP_OBJ.scale.set(it.sx, it.sy, it.sz);
      TEMP_OBJ.updateMatrix();
      mesh.setMatrixAt(i, TEMP_OBJ.matrix);
      if (it.colorHex) {
        hasPerInstanceColor = true;
        TEMP_COLOR.set(it.colorHex);
        mesh.setColorAt(i, TEMP_COLOR);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (hasPerInstanceColor && mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
    mesh.computeBoundingSphere();
    invalidate();
  }, [items, invalidate]);

  if (items.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, undefined, items.length]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      frustumCulled={false}
    >
      <meshStandardMaterial color={color} roughness={roughness} metalness={metalness} />
    </instancedMesh>
  );
};

/**
 * Renders crisp green available slot boxes ("kotak hijau") on unoccupied floor or rack slots.
 */
const AvailableGreenBoxes3D: React.FC<{
  pads: AvailablePadInstance[];
  textures: Warehouse3DTextures;
}> = ({ pads, textures }) => {
  const boxItems = useMemo<BoxInstanceSpec[]>(
    () =>
      pads.map((p) => ({
        x: p.x,
        y: p.y + 0.016,
        z: p.z,
        sx: p.sx,
        sy: 0.06,
        sz: p.sz,
      })),
    [pads]
  );

  if (boxItems.length === 0) return null;

  return (
    <InstancedBoxes
      items={boxItems}
      color="#ffffff"
      map={textures.availableSlotMap}
      roughness={0.72}
      metalness={0.04}
    />
  );
};

/**
 * Multi-type semi-realistic warehouse cargo renderer (Box, Resin Bag, Drum, Trolley, Crate, Steel Coil).
 * Uses instanced geometry (1–3 draw calls per storage zone) to keep software WebGL fast.
 */
const CargoItems3D: React.FC<{
  items: CargoSlotSpec[];
  cargoType: CargoVisualType;
  textures: Warehouse3DTextures;
  visualStyle: VisualStyle3D;
  statusColor: string;
  isSelected: boolean;
  isSoftwareGl: boolean;
}> = ({ items, cargoType, textures, visualStyle, statusColor, isSelected, isSoftwareGl }) => {
  const built = useMemo(() => {
    const primaryBoxes: BoxInstanceSpec[] = [];
    const accentBoxes: BoxInstanceSpec[] = [];
    const verticalCyls: BoxInstanceSpec[] = [];
    const horizCyls: BoxInstanceSpec[] = [];

    const pickColor = (palette: string[], variant: number) =>
      isSelected ? '#fbbf24' : visualStyle === 'status' ? statusColor : palette[variant % palette.length];

    if (cargoType === 'drum') {
      for (const it of items) {
        const dRadX = Math.min(it.sx * 0.44, 0.56);
        const dRadZ = Math.min(it.sz * 0.44, 0.56);
        const dDiam = Math.max(0.24, Math.min(dRadX, dRadZ));
        const ox = Math.min(it.sx * 0.24, dDiam * 0.55);
        const oz = Math.min(it.sz * 0.24, dDiam * 0.55);
        const drumH = Math.max(0.35, it.sy * 0.94);
        const drumY = it.y - it.sy / 2 + drumH / 2;
        const col = pickColor(DRUM_TINTS, it.tintVariant);
        const offsets: Array<[number, number]> =
          it.sx >= 0.72 && it.sz >= 0.68
            ? [
                [-ox, -oz],
                [ox, -oz],
                [-ox, oz],
                [ox, oz],
              ]
            : [
                [-ox * 0.65, 0],
                [ox * 0.65, 0],
              ];
        for (const [dx, dz] of offsets) {
          verticalCyls.push({ x: it.x + dx, y: drumY, z: it.z + dz, sx: dDiam, sy: drumH, sz: dDiam, colorHex: col });
          // Silver steel top rim ring
          accentBoxes.push({
            x: it.x + dx,
            y: drumY + drumH / 2 + 0.012,
            z: it.z + dz,
            sx: dDiam * 0.78,
            sy: 0.024,
            sz: dDiam * 0.78,
            colorHex: '#e2e8f0',
          });
        }
      }
    } else if (cargoType === 'resin_bag') {
      for (const it of items) {
        const col = pickColor(RESIN_TINTS, it.tintVariant);
        // Slightly bulged FIBC jumbo sack main body + cinched upper shoulder & fill spout
        const bodyH = it.sy * 0.84;
        const baseBottom = it.y - it.sy / 2;
        primaryBoxes.push({
          x: it.x,
          y: baseBottom + bodyH / 2,
          z: it.z,
          sx: it.sx * 0.95,
          sy: bodyH,
          sz: it.sz * 0.95,
          colorHex: col,
        });
        // Top cinched sack dome + lifting spout
        accentBoxes.push({
          x: it.x,
          y: baseBottom + bodyH + it.sy * 0.07,
          z: it.z,
          sx: it.sx * 0.72,
          sy: it.sy * 0.14,
          sz: it.sz * 0.72,
          colorHex: '#e2e8f0',
        });
      }
    } else if (cargoType === 'trolley') {
      for (const it of items) {
        const baseBottom = it.y - it.sy / 2;
        const deckH = 0.1;
        const frameH = Math.max(0.55, it.sy);
        const dx = it.sx / 2 - 0.04;
        const dz = it.sz / 2 - 0.04;
        // Steel roll-cage deck, 4 upright posts, side mesh rail & push bar
        accentBoxes.push({ x: it.x, y: baseBottom + 0.12, z: it.z, sx: it.sx, sy: deckH, sz: it.sz, colorHex: '#334155' });
        accentBoxes.push({ x: it.x - dx, y: baseBottom + frameH / 2 + 0.08, z: it.z - dz, sx: 0.05, sy: frameH, sz: 0.05, colorHex: '#475569' });
        accentBoxes.push({ x: it.x + dx, y: baseBottom + frameH / 2 + 0.08, z: it.z - dz, sx: 0.05, sy: frameH, sz: 0.05, colorHex: '#475569' });
        accentBoxes.push({ x: it.x - dx, y: baseBottom + frameH / 2 + 0.08, z: it.z + dz, sx: 0.05, sy: frameH, sz: 0.05, colorHex: '#475569' });
        accentBoxes.push({ x: it.x + dx, y: baseBottom + frameH / 2 + 0.08, z: it.z + dz, sx: 0.05, sy: frameH, sz: 0.05, colorHex: '#475569' });
        // Blue push-handle crossbar on top
        accentBoxes.push({ x: it.x - dx, y: baseBottom + frameH + 0.06, z: it.z, sx: 0.06, sy: 0.06, sz: it.sz, colorHex: '#0284c7' });
        accentBoxes.push({ x: it.x + dx, y: baseBottom + frameH + 0.06, z: it.z, sx: 0.06, sy: 0.06, sz: it.sz, colorHex: '#0284c7' });
        // Goods parcel loaded inside the roll-cage trolley
        const loadH = Math.max(0.28, frameH * 0.64);
        primaryBoxes.push({
          x: it.x,
          y: baseBottom + 0.18 + loadH / 2,
          z: it.z,
          sx: it.sx * 0.78,
          sy: loadH,
          sz: it.sz * 0.78,
          colorHex: pickColor(CARTON_TINTS, it.tintVariant),
        });
      }
    } else if (cargoType === 'crate') {
      for (const it of items) {
        primaryBoxes.push({
          x: it.x,
          y: it.y,
          z: it.z,
          sx: it.sx * 0.94,
          sy: it.sy * 0.92,
          sz: it.sz * 0.94,
          colorHex: pickColor(CRATE_TINTS, it.tintVariant),
        });
      }
    } else if (cargoType === 'steel_coil') {
      for (const it of items) {
        const baseBottom = it.y - it.sy / 2;
        const coilDiam = Math.max(0.34, Math.min(it.sy * 0.92, it.sz * 0.88));
        const coilLen = Math.max(0.4, it.sx * 0.88);
        // Timber saddle chocks under coil
        accentBoxes.push({
          x: it.x,
          y: baseBottom + 0.06,
          z: it.z - coilDiam * 0.28,
          sx: coilLen * 0.92,
          sy: 0.12,
          sz: 0.14,
          colorHex: '#9a6f3f',
        });
        accentBoxes.push({
          x: it.x,
          y: baseBottom + 0.06,
          z: it.z + coilDiam * 0.28,
          sx: coilLen * 0.92,
          sy: 0.12,
          sz: 0.14,
          colorHex: '#9a6f3f',
        });
        // Horizontal rolled coil cylinder
        horizCyls.push({
          x: it.x,
          y: baseBottom + 0.06 + coilDiam / 2,
          z: it.z,
          sx: coilLen,
          sy: coilDiam,
          sz: coilDiam,
          colorHex: pickColor(COIL_TINTS, it.tintVariant),
        });
      }
    } else if (cargoType === 'small_carton_box') {
      // Multi-box stack of small corrugated cartons sitting neatly on each wooden pallet
      const maxSub = items.length > 600 ? 1 : items.length > 180 ? 4 : 8;
      for (const it of items) {
        const subBoxes = computeSmallCartonSubBoxes(it, maxSub);
        for (const sb of subBoxes) {
          primaryBoxes.push({
            x: sb.x,
            y: sb.y,
            z: sb.z,
            sx: sb.sx,
            sy: sb.sy,
            sz: sb.sz,
            colorHex: pickColor(CARTON_TINTS, sb.tintVariant),
          });
        }
      }
    } else if (cargoType === 'polybox') {
      // Heavy-duty collapsible industrial plastic pallet container (integrated dark charcoal 3-runner base + ribbed walls + top rim)
      for (const it of items) {
        const baseBottom = it.y - it.sy / 2;
        const runnerH = Math.min(0.11, it.sy * 0.12);
        const deckH = 0.045;
        const topRimH = 0.045;
        const wallH = Math.max(0.28, it.sy - runnerH - deckH - topRimH);
        const runnerW = Math.max(0.08, it.sz * 0.14);
        const runnerOffZ = it.sz * 0.41;

        // 3 parallel dark-charcoal plastic forklift pallet runners
        accentBoxes.push({
          x: it.x,
          y: baseBottom + runnerH / 2,
          z: it.z - runnerOffZ,
          sx: it.sx,
          sy: runnerH,
          sz: runnerW,
          colorHex: '#1e293b',
        });
        accentBoxes.push({
          x: it.x,
          y: baseBottom + runnerH / 2,
          z: it.z,
          sx: it.sx,
          sy: runnerH,
          sz: runnerW,
          colorHex: '#1e293b',
        });
        accentBoxes.push({
          x: it.x,
          y: baseBottom + runnerH / 2,
          z: it.z + runnerOffZ,
          sx: it.sx,
          sy: runnerH,
          sz: runnerW,
          colorHex: '#1e293b',
        });
        // Solid molded plastic pallet deck plate
        accentBoxes.push({
          x: it.x,
          y: baseBottom + runnerH + deckH / 2,
          z: it.z,
          sx: it.sx,
          sy: deckH,
          sz: it.sz,
          colorHex: '#334155',
        });
        // Molded ribbed polypropylene main Polybox body (flush to pallet footprint)
        primaryBoxes.push({
          x: it.x,
          y: baseBottom + runnerH + deckH + wallH / 2,
          z: it.z,
          sx: it.sx * 0.99,
          sy: wallH,
          sz: it.sz * 0.99,
          colorHex: pickColor(POLYBOX_TINTS, it.tintVariant),
        });
        // Reinforced dark-slate top collar rim
        accentBoxes.push({
          x: it.x,
          y: baseBottom + runnerH + deckH + wallH + topRimH / 2,
          z: it.z,
          sx: it.sx * 1.005,
          sy: topRimH,
          sz: it.sz * 1.005,
          colorHex: '#475569',
        });
      }
    } else {
      // Default: carton_box (1 Box per Pallet, flush to pallet footprint)
      for (const it of items) {
        primaryBoxes.push({
          x: it.x,
          y: it.y,
          z: it.z,
          sx: it.sx,
          sy: it.sy,
          sz: it.sz,
          colorHex: pickColor(CARTON_TINTS, it.tintVariant),
        });
      }
    }

    return { primaryBoxes, accentBoxes, verticalCyls, horizCyls };
  }, [items, cargoType, visualStyle, statusColor, isSelected]);

  if (items.length === 0) return null;

  const primaryMap =
    cargoType === 'resin_bag'
      ? textures.resinBagMap
      : cargoType === 'crate'
      ? textures.crateMap
      : cargoType === 'polybox'
      ? textures.polyboxMap
      : textures.cardboardMap;

  return (
    <>
      <InstancedBoxes
        items={built.primaryBoxes}
        map={primaryMap}
        roughness={
          cargoType === 'crate' || cargoType === 'polybox'
            ? 0.48
            : cargoType === 'resin_bag'
            ? 0.88
            : 0.82
        }
        metalness={cargoType === 'crate' || cargoType === 'polybox' ? 0.12 : 0.04}
        castShadow={!isSoftwareGl}
        receiveShadow={!isSoftwareGl}
      />
      <InstancedBoxes
        items={built.accentBoxes}
        roughness={cargoType === 'trolley' ? 0.42 : cargoType === 'polybox' ? 0.52 : 0.65}
        metalness={cargoType === 'trolley' ? 0.62 : cargoType === 'polybox' ? 0.14 : 0.25}
      />
      <InstancedGeometryItems
        geometry={UNIT_CYL_GEO}
        items={built.verticalCyls}
        roughness={0.34}
        metalness={0.48}
        castShadow={!isSoftwareGl}
        receiveShadow={!isSoftwareGl}
      />
      <InstancedGeometryItems
        geometry={UNIT_HORIZ_CYL_GEO}
        items={built.horizCyls}
        roughness={0.3}
        metalness={0.72}
        castShadow={!isSoftwareGl}
        receiveShadow={!isSoftwareGl}
      />
    </>
  );
};

const StudioEnvironment: React.FC<{
  cameraPreset: CameraPreset;
  center: [number, number, number];
  span: number;
  exportTrigger: number;
  floorName: string;
  lightingMode: LightingMode3D;
  repaintKey: string;
}> = ({ cameraPreset, center, span, exportTrigger, floorName, lightingMode, repaintKey }) => {
  const { gl, scene, camera, invalidate } = useThree();

  // Setup studio PMREM environment & color pipeline once
  useEffect(() => {
    gl.outputColorSpace = THREE.SRGBColorSpace;
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    const pmrem = new THREE.PMREMGenerator(gl);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmrem.dispose();
    invalidate();
    return () => {
      envRT.dispose();
    };
  }, [gl, scene, invalidate]);

  useEffect(() => {
    gl.toneMappingExposure = lightingMode === 'day' ? 1.06 : 1.02;
    invalidate();
  }, [gl, lightingMode, invalidate]);

  // Trigger demand repaint whenever scene state toggles
  useEffect(() => {
    invalidate();
  }, [repaintKey, invalidate]);

  // Apply camera presets cleanly
  useEffect(() => {
    const [cx, , cz] = center;
    const dist = Math.max(24, span * 0.88);
    if (cameraPreset === 'isometric') {
      camera.position.set(cx + dist * 0.68, dist * 0.52, cz + dist * 0.72);
    } else if (cameraPreset === 'top') {
      camera.position.set(cx, dist * 1.18, cz + 0.01);
    } else if (cameraPreset === 'front') {
      camera.position.set(cx, Math.max(8, dist * 0.16), cz + dist * 0.92);
    } else if (cameraPreset === 'side') {
      camera.position.set(cx + dist * 0.92, Math.max(8, dist * 0.16), cz);
    } else if (cameraPreset === 'walkthrough') {
      camera.position.set(cx - span * 0.08, 3.0, cz + span * 0.26);
      camera.lookAt(cx, 2.2, cz - span * 0.24);
      camera.updateProjectionMatrix();
      invalidate();
      return;
    }
    camera.lookAt(cx, 1.8, cz);
    camera.updateProjectionMatrix();
    invalidate();
  }, [cameraPreset, center, span, camera, invalidate]);

  // PNG Snapshot export
  useEffect(() => {
    if (exportTrigger === 0) return;
    gl.render(scene, camera);
    const dataUrl = gl.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `WH360_3D_${floorName.replace(/\s+/g, '_')}.png`;
    a.click();
  }, [exportTrigger, gl, scene, camera, floorName]);

  return null;
};

const FloorShell3D: React.FC<{
  floor: Floor;
  doors: DoorCutoutCandidate[];
  textures: Warehouse3DTextures;
  showWalls: boolean;
  showRoof: boolean;
  sectionHeight: number;
  lightingMode: LightingMode3D;
  isBaseFloor: boolean;
  isSoftwareGl: boolean;
}> = ({ floor, doors, textures, showWalls, showRoof, sectionHeight, lightingMode, isBaseFloor, isSoftwareGl }) => {
  // Extruded floor slab with meter-normalized UVs (1 concrete 2x2 tile per 8m -> 4m expansion joints)
  const { slabGeo, roofGeo, bounds } = useMemo(() => {
    const shape = new THREE.Shape();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    floor.boundary.forEach(([x, y], idx) => {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      if (idx === 0) shape.moveTo(x, -y);
      else shape.lineTo(x, -y);
    });
    shape.closePath();

    const slab = new THREE.ExtrudeGeometry(shape, { depth: 0.28, bevelEnabled: false });
    slab.rotateX(-Math.PI / 2);
    const uvAttr = slab.attributes.uv;
    if (uvAttr) {
      for (let i = 0; i < uvAttr.count; i++) {
        uvAttr.setXY(i, uvAttr.getX(i) / 96, uvAttr.getY(i) / 96);
      }
      uvAttr.needsUpdate = true;
    }

    const roof = new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false });
    roof.rotateX(-Math.PI / 2);

    return {
      slabGeo: slab,
      roofGeo: roof,
      bounds: {
        minX,
        maxX,
        minY,
        maxY,
        cx: (minX + maxX) / 2,
        cz: (minY + maxY) / 2,
        w: Math.max(10, maxX - minX),
        d: Math.max(10, maxY - minY),
      },
    };
  }, [floor.boundary]);

  useEffect(() => {
    return () => {
      slabGeo.dispose();
      roofGeo.dispose();
    };
  }, [slabGeo, roofGeo]);

  const wallHeight = Math.min(floor.height, sectionHeight);

  // Automatic wall panel generation: splits around every nearby door / rolling door so doorways stay genuinely open
  const wallSegments = useMemo(() => {
    const segs: Array<{
      x1: number;
      y1: number;
      cx: number;
      cz: number;
      len: number;
      angle: number;
      panels: Array<{
        tCenter: number;
        yCenter: number;
        length: number;
        height: number;
        isHeader: boolean;
        geo: THREE.BoxGeometry;
      }>;
    }> = [];

    for (let i = 0; i < floor.boundary.length; i++) {
      const [x1, y1] = floor.boundary[i];
      const [x2, y2] = floor.boundary[(i + 1) % floor.boundary.length];
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len < 0.2) continue;
      const angle = Math.atan2(y2 - y1, x2 - x1);

      const openings = computeWallOpeningsForSegment(x1, y1, x2, y2, doors);
      const subPanels = buildWallPanelsWithOpenings(len, wallHeight, openings);

      const panels = subPanels.map((sp) => {
        const geo = new THREE.BoxGeometry(sp.length, sp.height, 0.3);
        const uv = geo.attributes.uv;
        const repeatFactor = Math.max(0.08, sp.length / 60);
        // Map V vertically so header panels above doors only show upper cladding + clerestory (never yellow kickboard!)
        const vMin = Math.max(0, Math.min(1, sp.yBottom / Math.max(0.1, wallHeight)));
        const vMax = Math.max(vMin, Math.min(1, (sp.yBottom + sp.height) / Math.max(0.1, wallHeight)));
        for (let k = 0; k < uv.count; k++) {
          uv.setX(k, uv.getX(k) * repeatFactor);
          uv.setY(k, vMin + uv.getY(k) * (vMax - vMin));
        }
        uv.needsUpdate = true;

        return {
          tCenter: sp.tCenter - len / 2,
          yCenter: sp.yBottom + sp.height / 2,
          length: sp.length,
          height: sp.height,
          isHeader: sp.isHeader,
          geo,
        };
      });

      segs.push({ x1, y1, cx: (x1 + x2) / 2, cz: (y1 + y2) / 2, len, angle, panels });
    }
    return segs;
  }, [floor.boundary, wallHeight, doors]);

  useEffect(() => {
    return () => {
      wallSegments.forEach((s) => s.panels.forEach((p) => p.geo.dispose()));
    };
  }, [wallSegments]);

  // Lightweight steel roof trusses (instanced) when roof is visible
  const roofTrusses = useMemo<BoxInstanceSpec[]>(() => {
    if (!showRoof) return [];
    const items: BoxInstanceSpec[] = [];
    const step = Math.max(8, Math.round(bounds.w / 10));
    for (let x = bounds.minX + step * 0.5; x < bounds.maxX - 1; x += step) {
      items.push({
        x,
        y: floor.height - 0.32,
        z: bounds.cz,
        sx: 0.22,
        sy: 0.36,
        sz: bounds.d - 0.6,
      });
    }
    return items;
  }, [showRoof, bounds, floor.height]);

  const yardSpan = Math.max(bounds.w, bounds.d) * 3.8 + 120;
  const isElevatedMezzanine = !isBaseFloor && floor.elevation > 0;

  return (
    <group position={[0, floor.elevation, 0]}>
      {/* Surrounding Industrial Yard Ground Apron (base floor only) */}
      {isBaseFloor && (
        <mesh
          position={[bounds.cx, -0.32, bounds.cz]}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow={!isSoftwareGl}
        >
          <planeGeometry args={[yardSpan, yardSpan]} />
          <meshStandardMaterial
            color={lightingMode === 'day' ? '#aeb9c7' : '#0f172a'}
            roughness={0.94}
            metalness={0.02}
          />
        </mesh>
      )}

      {/* Concrete Foundation Slab (or Galvanized Steel Mezzanine Deck for elevated levels) */}
      <mesh geometry={slabGeo} position={[0, -0.28, 0]} receiveShadow={!isSoftwareGl}>
        <meshStandardMaterial
          map={isElevatedMezzanine ? textures.mezzanineDeckMap : textures.concreteMap}
          bumpMap={isElevatedMezzanine ? undefined : textures.concreteBump}
          bumpScale={0.035}
          color={
            isElevatedMezzanine
              ? '#cbd5e1'
              : lightingMode === 'day'
              ? '#f1f5f9'
              : '#cbd5e1'
          }
          roughness={isElevatedMezzanine ? 0.55 : 0.82}
          metalness={isElevatedMezzanine ? 0.45 : 0.05}
        />
      </mesh>

      {/* Perimeter Insulated Cladding Walls (with automatic door cutouts) on Base Floor; Guardrails on Elevated Mezzanine */}
      {showWalls &&
        (isElevatedMezzanine
          ? wallSegments.map((w, idx) => (
              <group key={`mrail-${idx}`} position={[w.cx, 0, w.cz]} rotation={[0, -w.angle, 0]}>
                {w.panels
                  .filter((p) => !p.isHeader)
                  .map((p, pidx) => (
                    <group key={`mrail-p-${pidx}`} position={[p.tCenter, 0, 0]}>
                      <mesh position={[0, 1.05, 0]}>
                        <boxGeometry args={[p.length, 0.06, 0.06]} />
                        <meshStandardMaterial color="#eab308" roughness={0.42} metalness={0.35} />
                      </mesh>
                      <mesh position={[0, 0.55, 0]}>
                        <boxGeometry args={[p.length, 0.05, 0.05]} />
                        <meshStandardMaterial color="#eab308" roughness={0.42} metalness={0.35} />
                      </mesh>
                      <mesh position={[0, 0.14, 0]}>
                        <boxGeometry args={[p.length, 0.14, 0.04]} />
                        <meshStandardMaterial color="#ca8a04" roughness={0.5} metalness={0.3} />
                      </mesh>
                    </group>
                  ))}
              </group>
            ))
          : wallSegments.map((w, idx) => (
              <group key={`wall-${idx}`} position={[w.cx, 0, w.cz]} rotation={[0, -w.angle, 0]}>
                {w.panels.map((p, pidx) => (
                  <mesh
                    key={`wp-${pidx}`}
                    geometry={p.geo}
                    position={[p.tCenter, p.yCenter, 0]}
                    castShadow={!isSoftwareGl}
                    receiveShadow={!isSoftwareGl}
                  >
                    <meshStandardMaterial
                      map={textures.wallCladdingMap}
                      color={lightingMode === 'day' ? '#ffffff' : '#cbd5e1'}
                      roughness={0.62}
                      metalness={0.22}
                    />
                  </mesh>
                ))}
                {/* Continuous Dark Steel Parapet Cap */}
                <mesh position={[0, wallHeight + 0.08, 0]}>
                  <boxGeometry args={[w.len + 0.08, 0.16, 0.4]} />
                  <meshStandardMaterial color="#334155" roughness={0.45} metalness={0.6} />
                </mesh>
              </group>
            )))}

      {/* Translucent Structural Skylight Roof & Steel Trusses (base floor envelope only) */}
      {showRoof && isBaseFloor && (
        <>
          <InstancedBoxes items={roofTrusses} color="#475569" roughness={0.45} metalness={0.7} />
          <mesh geometry={roofGeo} position={[0, floor.height - 0.1, 0]}>
            <meshStandardMaterial
              color="#cbd5e1"
              transparent
              opacity={0.22}
              roughness={0.35}
              metalness={0.35}
              depthWrite={false}
            />
          </mesh>
        </>
      )}
    </group>
  );
};

// --- Semi-Realistic Instanced Sub-Components ---

const SprRack3D: React.FC<{
  obj: LayoutObject;
  effHeight: number;
  isSelected: boolean;
  visualStyle: VisualStyle3D;
  textures: Warehouse3DTextures;
  isSoftwareGl: boolean;
  onSelect: (obj: LayoutObject) => void;
}> = ({ obj, effHeight, isSelected, visualStyle, textures, isSoftwareGl, onSelect }) => {
  const rotRad = -(obj.rotation * Math.PI) / 180;
  const statusColor = STATUS_HEX[obj.status] || '#16a34a';
  const cargoType: CargoVisualType = obj.properties.cargoVisualType || 'carton_box';

  const { uprights, beams, guards, pallets, cargoSlots, reservedPads, availablePads } = useMemo(() => {
    const spr = obj.properties.spr || {
      bays: Math.max(1, Math.round(obj.length / 2.7)),
      levels: Math.max(2, Math.min(6, Math.round(effHeight / 1.5))),
      ppPerBayLevel: 2,
      bayWidth: 2.7,
      bayDepth: obj.width,
      beamHeight: 1.5,
      palletLength: 1.2,
      palletWidth: 1.0,
      rackType: 'single' as const,
      occupiedPP: 0,
      reservedPP: 0,
      blockedPP: 0,
    };

    const metrics = calculateSprRackMetrics(obj);
    const bays = Math.max(1, Math.min(48, Math.round(spr.bays || obj.length / 2.7)));
    const levels = Math.max(1, Math.min(7, Math.round(spr.levels || 4)));
    const ppPerBay = Math.max(1, Math.min(3, Math.round(spr.ppPerBayLevel || 2)));
    const bayLen = obj.length / bays;
    // Strictly align row depth with capacity.ts (single = 1 row, double / back_to_back = 2 rows).
    // Never force a Single rack into 2 rows just because obj.width >= 2.0!
    const isDouble =
      obj.properties.spr
        ? spr.rackType === 'double' || spr.rackType === 'back_to_back'
        : obj.objectType === 'double_rack';

    const upList: BoxInstanceSpec[] = [];
    const bmList: BoxInstanceSpec[] = [];
    const gdList: BoxInstanceSpec[] = [];
    const palList: BoxInstanceSpec[] = [];
    const cgList: CargoSlotSpec[] = [];
    const resList: BoxInstanceSpec[] = [];
    const availList: AvailablePadInstance[] = [];

    const zFront = obj.width / 2 - 0.06;
    const zBack = -obj.width / 2 + 0.06;

    // Blue steel upright frames + horizontal side tie bars
    for (let bi = 0; bi <= bays; bi++) {
      const lx = -obj.length / 2 + bi * bayLen;
      upList.push({ x: lx, y: effHeight / 2, z: zBack, sx: 0.09, sy: effHeight, sz: 0.09 });
      upList.push({ x: lx, y: effHeight / 2, z: zFront, sx: 0.09, sy: effHeight, sz: 0.09 });
      if (isDouble) {
        upList.push({ x: lx, y: effHeight / 2, z: 0, sx: 0.08, sy: effHeight, sz: 0.14 });
      }
      for (let braceY = 0.7; braceY < effHeight - 0.2; braceY += 1.4) {
        upList.push({ x: lx, y: braceY, z: 0, sx: 0.05, sy: 0.05, sz: Math.max(0.1, obj.width - 0.12) });
      }
    }

    // Yellow corner upright protector guards at aisle ends
    const endXs = [-obj.length / 2, obj.length / 2];
    for (const ex of endXs) {
      gdList.push({ x: ex, y: 0.24, z: zFront + 0.03, sx: 0.16, sy: 0.48, sz: 0.16 });
      gdList.push({ x: ex, y: 0.24, z: zBack - 0.03, sx: 0.16, sy: 0.48, sz: 0.16 });
    }

    // Safety-orange horizontal load beams per level
    const levelH = effHeight / levels;
    for (let li = 1; li < levels; li++) {
      const beamY = li * levelH;
      bmList.push({ x: 0, y: beamY, z: zBack, sx: obj.length, sy: 0.12, sz: 0.07 });
      bmList.push({ x: 0, y: beamY, z: zFront, sx: obj.length, sy: 0.12, sz: 0.07 });
      if (isDouble) {
        bmList.push({ x: 0, y: beamY, z: -0.08, sx: obj.length, sy: 0.12, sz: 0.07 });
        bmList.push({ x: 0, y: beamY, z: 0.08, sx: obj.length, sy: 0.12, sz: 0.07 });
      }
    }

    const depthRows = isDouble ? [-obj.width * 0.25, obj.width * 0.25] : [0];
    const maxPalletDepth = Math.max(0.55, isDouble ? obj.width * 0.46 : obj.width - 0.14);
    const slotW = (bayLen - 0.18) / ppPerBay;
    const hasWoodPallet = cargoType !== 'trolley' && cargoType !== 'polybox';
    const {
      palletW,
      palletD: palletDepth,
      palletDeckH,
      boxW,
      boxD,
      boxH: cargoH,
    } = computeSprPalletBoxSize({
      slotWidth: slotW,
      maxDepth: maxPalletDepth,
      levelHeight: levelH,
      palletLength: spr.palletLength,
      palletWidth: spr.palletWidth,
      hasWoodPallet,
    });

    // Enumerate deterministic ordered slots (bay-by-bay, bottom-to-top) so visual fill matches exact entered numbers
    const allSlots: Array<{ px: number; shelfTopY: number; pz: number; seed: number }> = [];
    for (let bi = 0; bi < bays; bi++) {
      const bayStartX = -obj.length / 2 + bi * bayLen + 0.09;
      for (let pi = 0; pi < ppPerBay; pi++) {
        const px = bayStartX + (pi + 0.5) * slotW;
        for (let di = 0; di < depthRows.length; di++) {
          const pz = depthRows[di];
          for (let li = 0; li < levels; li++) {
            const shelfTopY = li === 0 ? 0.03 : li * levelH + 0.06;
            if (shelfTopY + palletDeckH + 0.3 > effHeight + 0.25) continue;
            if (allSlots.length >= 4000) break;
            allSlots.push({ px, shelfTopY, pz, seed: (bi * 7 + li * 5 + pi * 3 + di) % 4 });
          }
        }
      }
    }

    const states = computeSprRackSlotStates(
      allSlots.length,
      metrics.totalPP,
      metrics.occupiedPP,
      metrics.reservedPP
    );

    for (let i = 0; i < allSlots.length; i++) {
      const sl = allSlots[i];
      const st = states[i];
      if (st === 'occupied') {
        if (palletDeckH > 0) {
          palList.push({
            x: sl.px,
            y: sl.shelfTopY + palletDeckH / 2,
            z: sl.pz,
            sx: palletW,
            sy: palletDeckH,
            sz: palletDepth,
            colorHex: PALLET_TINTS[sl.seed % PALLET_TINTS.length],
          });
        }
        cgList.push({
          x: sl.px,
          y: sl.shelfTopY + palletDeckH + cargoH / 2,
          z: sl.pz,
          sx: boxW,
          sy: cargoH,
          sz: boxD,
          tintVariant: sl.seed,
        });
      } else if (st === 'reserved') {
        resList.push({
          x: sl.px,
          y: sl.shelfTopY + 0.04,
          z: sl.pz,
          sx: palletW,
          sy: 0.06,
          sz: palletDepth,
          colorHex: '#f59e0b',
        });
      } else {
        // Available slot -> crisp green box pad on beam/floor (zero fake cargo!)
        availList.push({
          x: sl.px,
          y: sl.shelfTopY + 0.02,
          z: sl.pz,
          sx: palletW,
          sz: palletDepth,
        });
      }
    }

    return {
      uprights: upList,
      beams: bmList,
      guards: gdList,
      pallets: palList,
      cargoSlots: cgList,
      reservedPads: resList,
      availablePads: availList,
    };
  }, [obj, effHeight, cargoType]);

  const beamColor = isSelected ? '#fde047' : visualStyle === 'status' ? statusColor : '#ea580c';
  const uprightColor = isSelected ? '#38bdf8' : '#1e40af';

  return (
    <group
      position={[obj.x, obj.z, obj.y]}
      rotation={[0, rotRad, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(obj);
      }}
    >
      <InstancedBoxes
        items={uprights}
        color={uprightColor}
        roughness={0.42}
        metalness={0.58}
        castShadow={!isSoftwareGl}
      />
      <InstancedBoxes
        items={beams}
        color={beamColor}
        roughness={0.44}
        metalness={0.35}
        castShadow={!isSoftwareGl}
      />
      <InstancedBoxes items={guards} color="#facc15" roughness={0.45} metalness={0.35} />
      <InstancedBoxes
        items={pallets}
        map={textures.woodPalletMap}
        roughness={0.85}
        metalness={0.05}
      />
      <CargoItems3D
        items={cargoSlots}
        cargoType={cargoType}
        textures={textures}
        visualStyle={visualStyle}
        statusColor={statusColor}
        isSelected={isSelected}
        isSoftwareGl={isSoftwareGl}
      />
      <InstancedBoxes items={reservedPads} color="#f59e0b" roughness={0.55} metalness={0.1} />
      <AvailableGreenBoxes3D pads={availablePads} textures={textures} />

      {/* Base Selection Highlight */}
      {isSelected && (
        <mesh position={[0, 0.025, 0]}>
          <boxGeometry args={[obj.length + 0.25, 0.035, obj.width + 0.25]} />
          <meshStandardMaterial color="#f59e0b" roughness={0.5} />
        </mesh>
      )}
    </group>
  );
};

const FloorStacking3D: React.FC<{
  obj: LayoutObject;
  effHeight: number;
  isSelected: boolean;
  visualStyle: VisualStyle3D;
  textures: Warehouse3DTextures;
  isSoftwareGl: boolean;
  onSelect: (obj: LayoutObject) => void;
}> = ({ obj, effHeight, isSelected, visualStyle, textures, isSoftwareGl, onSelect }) => {
  const rotRad = -(obj.rotation * Math.PI) / 180;
  const statusColor = STATUS_HEX[obj.status] || '#16a34a';
  const cargoType: CargoVisualType = obj.properties.cargoVisualType || 'carton_box';
  const isPoly = Boolean(obj.geometryType === 'polygon' && obj.polygonPoints && obj.polygonPoints.length >= 3);

  const polyPadGeo = useMemo(() => {
    if (!isPoly || !obj.polygonPoints) return null;
    const shape = new THREE.Shape();
    obj.polygonPoints.forEach(([px, py], i) => {
      if (i === 0) shape.moveTo(px, -py);
      else shape.lineTo(px, -py);
    });
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    return g;
  }, [isPoly, obj.polygonPoints]);

  useEffect(() => {
    return () => {
      polyPadGeo?.dispose();
    };
  }, [polyPadGeo]);

  const { palletBoxes, cargoSlots, availablePads, internalAisleBoxes, isAllAvailable } = useMemo(() => {
    const fs = obj.properties.floorStacking;
    const actualArea = isPoly && obj.polygonPoints ? polygonArea(obj.polygonPoints) : obj.length * obj.width;
    const metrics = calculateFloorStackingMetrics(obj, actualArea);
    const layers = Math.max(1, Math.min(6, fs?.stackLayers || Math.round(effHeight / 1.35) || 2));

    const plan = computeFloorStackLayout3D({
      length: obj.length,
      width: obj.width,
      height: effHeight,
      stackLayers: layers,
      palletLength: fs?.palletLength || 1.2,
      palletWidth: fs?.palletWidth || 1.0,
      totalPP: metrics.totalPP,
      occupiedPP: metrics.occupiedPP,
      polygonPoints: isPoly ? obj.polygonPoints : undefined,
      aisleMode: fs?.aisleMode,
      aisleAccessFactor: fs?.aisleAccessFactor,
      palletGap: fs?.palletGap,
      internalAisleWidth: fs?.internalAisleWidth,
      rowsPerBlock: fs?.rowsPerBlock,
      aisleOrientation: fs?.aisleOrientation,
    });

    const skipWoodPallet = cargoType === 'trolley' || cargoType === 'polybox';
    const pBoxes: BoxInstanceSpec[] = skipWoodPallet
      ? []
      : plan.pallets.map((p) => ({
          x: p.x,
          y: p.y,
          z: p.z,
          sx: p.sx,
          sy: p.sy,
          sz: p.sz,
          colorHex: PALLET_TINTS[p.tintVariant % PALLET_TINTS.length],
        }));

    const cSlots: CargoSlotSpec[] = plan.cargos.map((c, idx) => {
      const baseP = plan.pallets[idx];
      if (cargoType === 'polybox' && baseP) {
        const extraH = baseP.sy;
        return {
          x: c.x,
          y: c.y - extraH / 2,
          z: c.z,
          sx: baseP.sx * 0.985,
          sy: c.sy + extraH,
          sz: baseP.sz * 0.985,
          tintVariant: c.tintVariant,
        };
      }
      return {
        x: c.x,
        y: cargoType === 'trolley' ? c.y - 0.08 : c.y,
        z: c.z,
        sx: c.sx,
        sy: c.sy,
        sz: c.sz,
        tintVariant: c.tintVariant,
      };
    });

    const aisleBoxes: BoxInstanceSpec[] = plan.internalAisles.map((a) => ({
      x: a.x,
      y: 0.036,
      z: a.z,
      sx: a.sx,
      sy: 0.014,
      sz: a.sz,
    }));

    return {
      palletBoxes: pBoxes,
      cargoSlots: cSlots,
      availablePads: plan.availablePads,
      internalAisleBoxes: aisleBoxes,
      isAllAvailable: metrics.occupiedPP === 0,
    };
  }, [obj, effHeight, isPoly, cargoType]);

  const basePadColor = isSelected
    ? '#fde047'
    : isAllAvailable
    ? '#bbf7d0'
    : visualStyle === 'status'
    ? statusColor
    : '#e2e8f0';

  if (isPoly && polyPadGeo) {
    return (
      <group
        position={[0, obj.z, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(obj);
        }}
      >
        <mesh geometry={polyPadGeo} position={[0, 0.015, 0]} receiveShadow={!isSoftwareGl}>
          <meshStandardMaterial color={basePadColor} roughness={0.82} metalness={0.04} />
        </mesh>
        <InstancedBoxes
          items={internalAisleBoxes}
          map={textures.aisleLaneMap}
          color="#cbd5e1"
          roughness={0.8}
          metalness={0.05}
        />
        <InstancedBoxes
          items={palletBoxes}
          map={textures.woodPalletMap}
          roughness={0.86}
          metalness={0.05}
        />
        <CargoItems3D
          items={cargoSlots}
          cargoType={cargoType}
          textures={textures}
          visualStyle={visualStyle}
          statusColor={statusColor}
          isSelected={isSelected}
          isSoftwareGl={isSoftwareGl}
        />
        <AvailableGreenBoxes3D pads={availablePads} textures={textures} />
      </group>
    );
  }

  return (
    <group
      position={[obj.x, obj.z, obj.y]}
      rotation={[0, rotRad, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(obj);
      }}
    >
      {/* Painted Floor Stacking Bay Pad */}
      <mesh position={[0, 0.018, 0]} receiveShadow={!isSoftwareGl}>
        <boxGeometry args={[obj.length, 0.028, obj.width]} />
        <meshStandardMaterial
          map={isAllAvailable ? undefined : textures.stagingBayMap}
          color={basePadColor}
          roughness={0.78}
          metalness={0.05}
        />
      </mesh>
      <InstancedBoxes
        items={internalAisleBoxes}
        map={textures.aisleLaneMap}
        color="#cbd5e1"
        roughness={0.8}
        metalness={0.05}
      />
      <InstancedBoxes
        items={palletBoxes}
        map={textures.woodPalletMap}
        roughness={0.86}
        metalness={0.05}
      />
      <CargoItems3D
        items={cargoSlots}
        cargoType={cargoType}
        textures={textures}
        visualStyle={visualStyle}
        statusColor={statusColor}
        isSelected={isSelected}
        isSoftwareGl={isSoftwareGl}
      />
      <AvailableGreenBoxes3D pads={availablePads} textures={textures} />
    </group>
  );
};

const Nestainer3D: React.FC<{
  obj: LayoutObject;
  effHeight: number;
  isSelected: boolean;
  visualStyle: VisualStyle3D;
  textures: Warehouse3DTextures;
  isSoftwareGl: boolean;
  onSelect: (obj: LayoutObject) => void;
}> = ({ obj, effHeight, isSelected, visualStyle, textures, isSoftwareGl, onSelect }) => {
  const rotRad = -(obj.rotation * Math.PI) / 180;
  const statusColor = STATUS_HEX[obj.status] || '#0284c7';
  const cargoType: CargoVisualType = obj.properties.cargoVisualType || 'carton_box';
  const isPoly = Boolean(obj.geometryType === 'polygon' && obj.polygonPoints && obj.polygonPoints.length >= 3);

  const { frameBars, cargoSlots, availablePads } = useMemo(() => {
    const metrics = calculateNestainerMetrics(obj);
    const layers = Math.max(1, Math.min(4, obj.properties.nestainer?.stackHeight || Math.round(effHeight / 1.45) || 2));
    const layerH = effHeight / layers;

    const nestPlan = computeNestainerFootprintPlan({
      length: obj.length,
      width: obj.width,
      polygonPoints: isPoly ? obj.polygonPoints : undefined,
    });
    const cells = nestPlan.cells.map((c) => ({
      cx: c.x,
      cz: c.y,
      cageL: c.sx,
      cageW: c.sy,
      seed: c.seed,
    }));

    const totalSlots = cells.length * layers;
    const states = computeSprRackSlotStates(totalSlots, metrics.totalPP, metrics.occupiedPP, 0);

    const frames: BoxInstanceSpec[] = [];
    const cargos: CargoSlotSpec[] = [];
    const avails: AvailablePadInstance[] = [];
    let slotIdx = 0;

    for (const cell of cells) {
      const dx = cell.cageL / 2 - 0.04;
      const dz = cell.cageW / 2 - 0.04;
      for (let lv = 0; lv < layers; lv++) {
        const baseY = 0.02 + lv * layerH;
        frames.push({ x: cell.cx - dx, y: baseY + layerH / 2, z: cell.cz - dz, sx: 0.07, sy: layerH, sz: 0.07 });
        frames.push({ x: cell.cx + dx, y: baseY + layerH / 2, z: cell.cz - dz, sx: 0.07, sy: layerH, sz: 0.07 });
        frames.push({ x: cell.cx - dx, y: baseY + layerH / 2, z: cell.cz + dz, sx: 0.07, sy: layerH, sz: 0.07 });
        frames.push({ x: cell.cx + dx, y: baseY + layerH / 2, z: cell.cz + dz, sx: 0.07, sy: layerH, sz: 0.07 });
        frames.push({ x: cell.cx, y: baseY + 0.06, z: cell.cz, sx: cell.cageL, sy: 0.09, sz: cell.cageW });
        frames.push({ x: cell.cx, y: baseY + layerH - 0.04, z: cell.cz - dz, sx: cell.cageL, sy: 0.07, sz: 0.07 });
        frames.push({ x: cell.cx, y: baseY + layerH - 0.04, z: cell.cz + dz, sx: cell.cageL, sy: 0.07, sz: 0.07 });

        const st = states[slotIdx++];
        if (st === 'occupied') {
          const boxH = Math.max(0.35, layerH - 0.28);
          cargos.push({
            x: cell.cx,
            y: baseY + 0.11 + boxH / 2,
            z: cell.cz,
            sx: cell.cageL * 0.82,
            sy: boxH,
            sz: cell.cageW * 0.82,
            tintVariant: (cell.seed + lv) % 4,
          });
        } else {
          avails.push({
            x: cell.cx,
            y: baseY + 0.115,
            z: cell.cz,
            sx: cell.cageL * 0.84,
            sz: cell.cageW * 0.84,
          });
        }
      }
    }
    return { frameBars: frames, cargoSlots: cargos, availablePads: avails };
  }, [obj, effHeight, isPoly]);

  return (
    <group
      position={isPoly ? [0, obj.z, 0] : [obj.x, obj.z, obj.y]}
      rotation={isPoly ? [0, 0, 0] : [0, rotRad, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(obj);
      }}
    >
      <InstancedBoxes
        items={frameBars}
        color={isSelected ? '#fbbf24' : '#0369a1'}
        roughness={0.42}
        metalness={0.62}
        castShadow={!isSoftwareGl}
      />
      <CargoItems3D
        items={cargoSlots}
        cargoType={cargoType}
        textures={textures}
        visualStyle={visualStyle}
        statusColor={statusColor}
        isSelected={isSelected}
        isSoftwareGl={isSoftwareGl}
      />
      <AvailableGreenBoxes3D pads={availablePads} textures={textures} />
    </group>
  );
};

const SteelShelving3D: React.FC<{
  obj: LayoutObject;
  effHeight: number;
  isSelected: boolean;
  visualStyle: VisualStyle3D;
  textures: Warehouse3DTextures;
  isSoftwareGl: boolean;
  onSelect: (obj: LayoutObject) => void;
}> = ({ obj, effHeight, isSelected, visualStyle, textures, isSoftwareGl, onSelect }) => {
  const rotRad = -(obj.rotation * Math.PI) / 180;
  const statusColor = STATUS_HEX[obj.status] || '#475569';
  const isAvailable = obj.status === 'available';

  const { uprights, shelves, totes, availablePads } = useMemo(() => {
    const bays = Math.max(1, Math.min(20, Math.round(obj.length / 1.4)));
    const levels = Math.max(3, Math.min(6, Math.round(effHeight / 0.55)));
    const bayL = obj.length / bays;

    const upList: BoxInstanceSpec[] = [];
    const shList: BoxInstanceSpec[] = [];
    const ttList: BoxInstanceSpec[] = [];
    const avList: AvailablePadInstance[] = [];

    for (let bi = 0; bi <= bays; bi++) {
      const lx = -obj.length / 2 + bi * bayL;
      upList.push({ x: lx, y: effHeight / 2, z: -obj.width / 2 + 0.04, sx: 0.05, sy: effHeight, sz: 0.05 });
      upList.push({ x: lx, y: effHeight / 2, z: obj.width / 2 - 0.04, sx: 0.05, sy: effHeight, sz: 0.05 });
    }

    const lvlStep = effHeight / levels;
    for (let li = 0; li < levels; li++) {
      const sy = 0.08 + li * lvlStep;
      shList.push({ x: 0, y: sy, z: 0, sx: obj.length - 0.04, sy: 0.04, sz: obj.width - 0.04 });
      if (li < levels - 1) {
        for (let bi = 0; bi < bays; bi++) {
          const bx = -obj.length / 2 + (bi + 0.5) * bayL;
          if (isAvailable) {
            avList.push({ x: bx, y: sy + 0.03, z: 0, sx: bayL * 0.86, sz: obj.width * 0.82 });
          } else {
            for (let sub = -1; sub <= 1; sub += 2) {
              ttList.push({
                x: bx + sub * bayL * 0.22,
                y: sy + 0.02 + (lvlStep - 0.14) / 2,
                z: 0,
                sx: bayL * 0.36,
                sy: Math.max(0.18, lvlStep - 0.14),
                sz: obj.width * 0.78,
                colorHex: visualStyle === 'status' ? statusColor : TOTE_TINTS[(bi + li + (sub > 0 ? 1 : 0)) % TOTE_TINTS.length],
              });
            }
          }
        }
      }
    }

    return { uprights: upList, shelves: shList, totes: ttList, availablePads: avList };
  }, [obj, effHeight, visualStyle, statusColor, isAvailable]);

  return (
    <group
      position={[obj.x, obj.z, obj.y]}
      rotation={[0, rotRad, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(obj);
      }}
    >
      <InstancedBoxes items={uprights} color={isSelected ? '#f59e0b' : '#334155'} roughness={0.45} metalness={0.65} />
      <InstancedBoxes items={shelves} color="#cbd5e1" roughness={0.5} metalness={0.45} castShadow={!isSoftwareGl} />
      <InstancedBoxes items={totes} roughness={0.55} metalness={0.1} />
      <AvailableGreenBoxes3D pads={availablePads} textures={textures} />
    </group>
  );
};

const Mezzanine3D: React.FC<{
  obj: LayoutObject;
  sectionHeight: number;
  isSelected: boolean;
  textures: Warehouse3DTextures;
  isSoftwareGl: boolean;
  onSelect: (obj: LayoutObject) => void;
}> = ({ obj, sectionHeight, isSelected, textures, isSoftwareGl, onSelect }) => {
  const rotRad = -(obj.rotation * Math.PI) / 180;
  const deckY = resolveMezzanineDeckHeight(obj, sectionHeight);
  const isConcrete =
    obj.objectType === 'mezzanine_type1' || obj.properties.mezzanine?.mezzanineType === 1;
  const slabThickness = isConcrete ? 0.3 : 0.24;
  const colColor = isConcrete ? '#94a3b8' : '#334155';
  const colRoughness = isConcrete ? 0.78 : 0.45;
  const colMetalness = isConcrete ? 0.08 : 0.72;
  const colSize = isConcrete ? 0.34 : 0.24;
  const deckMap = isConcrete ? textures.concreteMap : textures.mezzanineDeckMap;
  const deckRoughness = isConcrete ? 0.78 : 0.52;
  const deckMetalness = isConcrete ? 0.08 : 0.48;

  // Polygon mezzanine support
  const polyGeo = useMemo(() => {
    if (obj.geometryType !== 'polygon' || !obj.polygonPoints || obj.polygonPoints.length < 3) return null;
    const shape = new THREE.Shape();
    obj.polygonPoints.forEach(([px, py], i) => {
      if (i === 0) shape.moveTo(px, -py);
      else shape.lineTo(px, -py);
    });
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: slabThickness, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    return g;
  }, [obj.geometryType, obj.polygonPoints, slabThickness]);

  useEffect(() => {
    return () => {
      polyGeo?.dispose();
    };
  }, [polyGeo]);

  if (polyGeo && obj.polygonPoints) {
    return (
      <group
        position={[0, obj.z, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(obj);
        }}
      >
        {obj.polygonPoints.map(([px, py], idx) => (
          <mesh key={`mpolycol-${idx}`} position={[px, deckY / 2, py]} castShadow={!isSoftwareGl}>
            <boxGeometry args={[colSize, deckY, colSize]} />
            <meshStandardMaterial color={colColor} roughness={colRoughness} metalness={colMetalness} />
          </mesh>
        ))}
        <mesh geometry={polyGeo} position={[0, deckY, 0]} receiveShadow={!isSoftwareGl}>
          <meshStandardMaterial
            map={deckMap}
            color={isSelected ? '#38bdf8' : isConcrete ? '#d6dbe0' : '#cbd5e1'}
            roughness={deckRoughness}
            metalness={deckMetalness}
          />
        </mesh>
      </group>
    );
  }

  // Rectangular mezzanine with structural steel grid columns + I-beam fascia + safety yellow guardrails
  const { columns, rails } = useMemo(() => {
    const cols: BoxInstanceSpec[] = [];
    const rl: BoxInstanceSpec[] = [];
    const nx = Math.max(2, Math.min(6, Math.ceil(obj.length / 6) + 1));
    const nz = Math.max(2, Math.min(5, Math.ceil(obj.width / 6) + 1));
    for (let ix = 0; ix < nx; ix++) {
      const px = -obj.length / 2 + 0.3 + (ix / (nx - 1)) * (obj.length - 0.6);
      for (let iz = 0; iz < nz; iz++) {
        const pz = -obj.width / 2 + 0.3 + (iz / (nz - 1)) * (obj.width - 0.6);
        cols.push({ x: px, y: deckY / 2, z: pz, sx: colSize, sy: deckY, sz: colSize });
      }
    }

    // Perimeter yellow guardrails (top rail, mid rail, toe kickboard, vertical stanchions)
    const railH = 1.05;
    const zEdges = [-obj.width / 2 + 0.06, obj.width / 2 - 0.06];
    const xEdges = [-obj.length / 2 + 0.06, obj.length / 2 - 0.06];

    for (const ze of zEdges) {
      rl.push({ x: 0, y: deckY + railH, z: ze, sx: obj.length, sy: 0.06, sz: 0.06 });
      rl.push({ x: 0, y: deckY + railH * 0.55, z: ze, sx: obj.length, sy: 0.05, sz: 0.05 });
      rl.push({ x: 0, y: deckY + 0.16, z: ze, sx: obj.length, sy: 0.14, sz: 0.04 });
      const posts = Math.max(2, Math.round(obj.length / 2.2));
      for (let i = 0; i <= posts; i++) {
        const px = -obj.length / 2 + 0.06 + (i / posts) * (obj.length - 0.12);
        rl.push({ x: px, y: deckY + railH / 2 + 0.08, z: ze, sx: 0.06, sy: railH, sz: 0.06 });
      }
    }
    for (const xe of xEdges) {
      rl.push({ x: xe, y: deckY + railH, z: 0, sx: 0.06, sy: 0.06, sz: obj.width });
      rl.push({ x: xe, y: deckY + railH * 0.55, z: 0, sx: 0.05, sy: 0.05, sz: obj.width });
      rl.push({ x: xe, y: deckY + 0.16, z: 0, sx: 0.04, sy: 0.14, sz: obj.width });
    }

    return { columns: cols, rails: rl };
  }, [obj.length, obj.width, deckY, colSize]);

  return (
    <group
      position={[obj.x, obj.z, obj.y]}
      rotation={[0, rotRad, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(obj);
      }}
    >
      <InstancedBoxes
        items={columns}
        color={colColor}
        roughness={colRoughness}
        metalness={colMetalness}
        castShadow={!isSoftwareGl}
      />
      {/* Structural Concrete or Steel Deck Slab */}
      <mesh position={[0, deckY, 0]} castShadow={!isSoftwareGl} receiveShadow={!isSoftwareGl}>
        <boxGeometry args={[obj.length, slabThickness, obj.width]} />
        <meshStandardMaterial
          map={deckMap}
          color={isSelected ? '#38bdf8' : isConcrete ? '#d6dbe0' : '#cbd5e1'}
          roughness={deckRoughness}
          metalness={deckMetalness}
        />
      </mesh>
      {/* Safety Yellow Guardrail System */}
      <InstancedBoxes items={rails} color="#eab308" roughness={0.42} metalness={0.35} />
    </group>
  );
};

const Room3D: React.FC<{
  obj: LayoutObject;
  effHeight: number;
  sectionHeight: number;
  doors: DoorCutoutCandidate[];
  isSelected: boolean;
  textures: Warehouse3DTextures;
  isSoftwareGl: boolean;
  onSelect: (obj: LayoutObject) => void;
}> = ({ obj, effHeight, sectionHeight, doors, isSelected, textures, isSoftwareGl, onSelect }) => {
  const rotRad = -(obj.rotation * Math.PI) / 180;
  const isAc = obj.objectType === 'ac_room';
  const roofColor = isAc ? '#0369a1' : obj.objectType === 'kantin' ? '#92400e' : '#1e293b';

  // Unified AC Room geometry (Rectangle, Polygon, and L-Shape share the exact same white-wall + blue-roof model)
  const acData = useMemo(() => {
    if (!isAc) return null;
    const footprint = getRoomFootprintPolygon(obj);
    if (footprint.length < 3) return null;

    const shape = new THREE.Shape();
    footprint.forEach(([px, py], i) => {
      if (i === 0) shape.moveTo(px, -py);
      else shape.lineTo(px, -py);
    });
    shape.closePath();

    const floorGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false });
    floorGeo.rotateX(-Math.PI / 2);

    const roofGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false });
    roofGeo.rotateX(-Math.PI / 2);

    const wallSegments = buildAcRoomWallSegments(obj, effHeight, doors);
    const roofAnchor = computeInteriorRoofAnchor(footprint);

    return { footprint, floorGeo, roofGeo, wallSegments, roofAnchor };
  }, [isAc, obj, effHeight, doors]);

  useEffect(() => {
    return () => {
      acData?.floorGeo.dispose();
      acData?.roofGeo.dispose();
    };
  }, [acData]);

  // Non-AC Polygon room fallback (office / kantin / toilet / maintenance)
  const polyGeo = useMemo(() => {
    if (isAc) return null;
    if (obj.geometryType !== 'polygon' || !obj.polygonPoints || obj.polygonPoints.length < 3) return null;
    const shape = new THREE.Shape();
    obj.polygonPoints.forEach(([px, py], i) => {
      if (i === 0) shape.moveTo(px, -py);
      else shape.lineTo(px, -py);
    });
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.2, effHeight), bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    return g;
  }, [isAc, obj.geometryType, obj.polygonPoints, effHeight]);

  useEffect(() => {
    return () => {
      polyGeo?.dispose();
    };
  }, [polyGeo]);

  if (isAc && acData) {
    const wallColor = isSelected ? '#fef08a' : '#f8fafc';
    const trimColor = isSelected ? '#eab308' : '#cbd5e1';
    const acRoofColor = isSelected ? '#0284c7' : '#0369a1';
    const showRoofCap = sectionHeight >= obj.z + obj.height - 0.08;
    const wallThickness = 0.18;
    const hvacW = Math.min(1.5, Math.max(0.7, acData.roofAnchor.clearance * 0.85));
    const hvacD = Math.min(1.1, Math.max(0.6, acData.roofAnchor.clearance * 0.65));

    return (
      <group
        position={[0, obj.z, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(obj);
        }}
      >
        {/* Clean insulated AC Room interior epoxy floor */}
        <mesh geometry={acData.floorGeo} position={[0, 0.015, 0]} receiveShadow={!isSoftwareGl}>
          <meshStandardMaterial color="#f1f5f9" roughness={0.62} metalness={0.08} />
        </mesh>

        {/* Unified Solid White Insulated Perimeter Walls (NO glass, auto-cut wherever user places doors) */}
        {acData.wallSegments.map((seg, sIdx) => (
          <group key={`ac-edge-${sIdx}`} position={[seg.cx, 0, seg.cz]} rotation={[0, -seg.angle, 0]}>
            {seg.panels.map((p, pIdx) => (
              <group key={`ac-wp-${sIdx}-${pIdx}`} position={[p.localX, 0, 0]}>
                <mesh position={[0, p.yCenter, 0]} castShadow={!isSoftwareGl} receiveShadow={!isSoftwareGl}>
                  <boxGeometry args={[p.length, p.height, wallThickness]} />
                  <meshStandardMaterial color={wallColor} roughness={0.55} metalness={0.08} />
                </mesh>
                {!p.isHeader && effHeight >= 0.35 && (
                  <mesh position={[0, 0.08, 0]}>
                    <boxGeometry args={[p.length + 0.01, 0.16, wallThickness + 0.03]} />
                    <meshStandardMaterial color={trimColor} roughness={0.58} metalness={0.18} />
                  </mesh>
                )}
              </group>
            ))}

            {/* Matching Blue Roof Fascia Beam along every perimeter edge */}
            {showRoofCap && (
              <mesh position={[0, effHeight + 0.1, 0]} castShadow={!isSoftwareGl}>
                <boxGeometry args={[seg.length, 0.2, wallThickness + 0.06]} />
                <meshStandardMaterial color={acRoofColor} roughness={0.45} metalness={0.45} />
              </mesh>
            )}
          </group>
        ))}

        {/* Seamless White Corner Posts + Blue Roof Corner Caps at every footprint vertex */}
        {acData.footprint.map(([vx, vy], vIdx) => (
          <group key={`ac-vtx-${vIdx}`} position={[vx, 0, vy]}>
            <mesh position={[0, effHeight / 2, 0]} castShadow={!isSoftwareGl}>
              <boxGeometry args={[wallThickness, effHeight, wallThickness]} />
              <meshStandardMaterial color={wallColor} roughness={0.55} metalness={0.08} />
            </mesh>
            {showRoofCap && (
              <mesh position={[0, effHeight + 0.1, 0]}>
                <boxGeometry args={[wallThickness + 0.06, 0.2, wallThickness + 0.06]} />
                <meshStandardMaterial color={acRoofColor} roughness={0.45} metalness={0.45} />
              </mesh>
            )}
          </group>
        ))}

        {/* Unified Blue Roof Slab matching exact Rectangle / Polygon / L-Shape footprint */}
        {showRoofCap && (
          <mesh geometry={acData.roofGeo} position={[0, effHeight, 0]} castShadow={!isSoftwareGl}>
            <meshStandardMaterial color={acRoofColor} roughness={0.45} metalness={0.45} />
          </mesh>
        )}

        {/* Rooftop HVAC Condenser Unit positioned at guaranteed interior roof anchor */}
        {showRoofCap && effHeight >= 2.0 && acData.roofAnchor.clearance >= 0.7 && (
          <mesh position={[acData.roofAnchor.x, effHeight + 0.52, acData.roofAnchor.y]} castShadow={!isSoftwareGl}>
            <boxGeometry args={[hvacW, 0.64, hvacD]} />
            <meshStandardMaterial color="#94a3b8" roughness={0.48} metalness={0.55} />
          </mesh>
        )}
      </group>
    );
  }

  if (polyGeo) {
    return (
      <group
        position={[0, obj.z, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(obj);
        }}
      >
        <mesh geometry={polyGeo} position={[0, 0.02, 0]} castShadow={!isSoftwareGl}>
          <meshStandardMaterial
            color={isSelected ? '#f59e0b' : '#cbd5e1'}
            roughness={0.55}
            metalness={0.22}
          />
        </mesh>
      </group>
    );
  }

  return (
    <group
      position={[obj.x, obj.z, obj.y]}
      rotation={[0, rotRad, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(obj);
      }}
    >
      {/* Glazed Partition Office / Room Shell */}
      <mesh position={[0, effHeight / 2, 0]} castShadow={!isSoftwareGl} receiveShadow={!isSoftwareGl}>
        <boxGeometry args={[obj.length, effHeight, obj.width]} />
        <meshStandardMaterial
          map={textures.officeFacadeMap}
          color={isSelected ? '#fde047' : '#ffffff'}
          roughness={0.42}
          metalness={0.25}
        />
      </mesh>
      {/* Architectural Overhanging Roof Fascia */}
      <mesh position={[0, effHeight + 0.09, 0]} castShadow={!isSoftwareGl}>
        <boxGeometry args={[obj.length + 0.24, 0.18, obj.width + 0.24]} />
        <meshStandardMaterial color={roofColor} roughness={0.45} metalness={0.55} />
      </mesh>
    </group>
  );
};

const Stairs3D: React.FC<{
  obj: LayoutObject;
  effHeight: number;
  isSelected: boolean;
  onSelect: (obj: LayoutObject) => void;
}> = ({ obj, effHeight, isSelected, onSelect }) => {
  const rotRad = -(obj.rotation * Math.PI) / 180;
  const steps = useMemo<BoxInstanceSpec[]>(() => {
    const count = Math.max(6, Math.min(16, Math.round(effHeight / 0.28)));
    const treadL = obj.length / count;
    const stepH = effHeight / count;
    const list: BoxInstanceSpec[] = [];
    for (let i = 0; i < count; i++) {
      list.push({
        x: -obj.length / 2 + (i + 0.5) * treadL,
        y: (i + 0.5) * stepH,
        z: 0,
        sx: treadL * 0.96,
        sy: Math.max(0.08, stepH * 0.85),
        sz: obj.width - 0.14,
      });
    }
    return list;
  }, [obj.length, obj.width, effHeight]);

  const slopeAngle = Math.atan2(effHeight, obj.length);
  const railLen = Math.hypot(obj.length, effHeight);

  return (
    <group
      position={[obj.x, obj.z, obj.y]}
      rotation={[0, rotRad, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(obj);
      }}
    >
      <InstancedBoxes items={steps} color={isSelected ? '#fbbf24' : '#64748b'} roughness={0.55} metalness={0.5} />
      {/* Yellow Safety Handrails */}
      {[-obj.width / 2 + 0.05, obj.width / 2 - 0.05].map((rz, idx) => (
        <mesh
          key={`srail-${idx}`}
          position={[0, effHeight / 2 + 0.85, rz]}
          rotation={[0, 0, slopeAngle]}
        >
          <boxGeometry args={[railLen, 0.06, 0.06]} />
          <meshStandardMaterial color="#eab308" roughness={0.4} metalness={0.35} />
        </mesh>
      ))}
    </group>
  );
};

const Column3D: React.FC<{
  obj: LayoutObject;
  effHeight: number;
  isSelected: boolean;
  textures: Warehouse3DTextures;
  isSoftwareGl: boolean;
  onSelect: (obj: LayoutObject) => void;
}> = ({ obj, effHeight, isSelected, textures, isSoftwareGl, onSelect }) => {
  const rotRad = -(obj.rotation * Math.PI) / 180;
  const isCircle = obj.objectType === 'column_circle';
  const collarH = Math.min(1.25, effHeight * 0.4);

  return (
    <group
      position={[obj.x, obj.z, obj.y]}
      rotation={[0, rotRad, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(obj);
      }}
    >
      {/* Concrete Base Plinth */}
      <mesh position={[0, 0.12, 0]} receiveShadow={!isSoftwareGl}>
        <boxGeometry args={[obj.length + 0.24, 0.24, obj.width + 0.24]} />
        <meshStandardMaterial color="#475569" roughness={0.75} metalness={0.25} />
      </mesh>
      {/* Safety Hazard Bumper Collar (lower 1.25m) */}
      {isCircle ? (
        <mesh
          geometry={UNIT_CYL_GEO}
          position={[0, 0.24 + collarH / 2, 0]}
          scale={[obj.length + 0.04, collarH, obj.length + 0.04]}
        >
          <meshStandardMaterial map={textures.hazardStripeMap} roughness={0.55} metalness={0.15} />
        </mesh>
      ) : (
        <mesh position={[0, 0.24 + collarH / 2, 0]}>
          <boxGeometry args={[obj.length + 0.04, collarH, obj.width + 0.04]} />
          <meshStandardMaterial map={textures.hazardStripeMap} roughness={0.55} metalness={0.15} />
        </mesh>
      )}
      {/* Upper Concrete/Steel Structural Column Shaft */}
      {isCircle ? (
        <mesh
          geometry={UNIT_CYL_GEO}
          position={[0, effHeight / 2, 0]}
          scale={[obj.length, effHeight, obj.length]}
          castShadow={!isSoftwareGl}
        >
          <meshStandardMaterial color={isSelected ? '#f59e0b' : '#94a3b8'} roughness={0.62} metalness={0.35} />
        </mesh>
      ) : (
        <mesh position={[0, effHeight / 2, 0]} castShadow={!isSoftwareGl}>
          <boxGeometry args={[obj.length, effHeight, obj.width]} />
          <meshStandardMaterial color={isSelected ? '#f59e0b' : '#94a3b8'} roughness={0.62} metalness={0.35} />
        </mesh>
      )}
    </group>
  );
};

const LoadingDoor3D: React.FC<{
  obj: LayoutObject;
  effHeight: number;
  isSelected: boolean;
  textures: Warehouse3DTextures;
  onSelect: (obj: LayoutObject) => void;
}> = ({ obj, effHeight, isSelected, textures, onSelect }) => {
  const rotRad = -(obj.rotation * Math.PI) / 180;
  const isDock = obj.objectType === 'loading_door';
  const doorH = Math.min(effHeight, isDock ? 4.2 : 2.3);
  const frameDepth = Math.max(0.42, obj.width);
  const clearSpan = Math.max(0.8, obj.length);
  const shutterDropH = isDock ? Math.max(0.85, doorH * 0.32) : 0;

  return (
    <group
      position={[obj.x, obj.z, obj.y]}
      rotation={[0, rotRad, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(obj);
      }}
    >
      {/* Steel Frame Jambs & Rolling Drum Header Housing */}
      <mesh position={[-clearSpan / 2, doorH / 2, 0]}>
        <boxGeometry args={[0.18, doorH, frameDepth + 0.08]} />
        <meshStandardMaterial color={isSelected ? '#fbbf24' : '#1e293b'} roughness={0.42} metalness={0.68} />
      </mesh>
      <mesh position={[clearSpan / 2, doorH / 2, 0]}>
        <boxGeometry args={[0.18, doorH, frameDepth + 0.08]} />
        <meshStandardMaterial color={isSelected ? '#fbbf24' : '#1e293b'} roughness={0.42} metalness={0.68} />
      </mesh>
      <mesh position={[0, doorH + (isDock ? 0.24 : 0.12), 0]}>
        <boxGeometry args={[clearSpan + 0.32, isDock ? 0.48 : 0.22, frameDepth + (isDock ? 0.26 : 0.1)]} />
        <meshStandardMaterial color="#334155" roughness={0.42} metalness={0.62} />
      </mesh>

      {isDock ? (
        <>
          {/* Semi-raised ribbed metallic rolling shutter at top of open bay — bottom 68% is genuinely open! */}
          <mesh position={[0, doorH - shutterDropH / 2, 0]}>
            <boxGeometry args={[clearSpan - 0.14, shutterDropH, 0.18]} />
            <meshStandardMaterial
              map={textures.shutterMap}
              color={isSelected ? '#fde047' : '#ffffff'}
              roughness={0.42}
              metalness={0.45}
            />
          </mesh>
          {/* Steel floor threshold plate */}
          <mesh position={[0, 0.015, 0]}>
            <boxGeometry args={[clearSpan, 0.03, frameDepth + 0.18]} />
            <meshStandardMaterial color="#475569" roughness={0.62} metalness={0.45} />
          </mesh>
          {/* Twin Safety-Yellow Protective Bollards flanking Loading Dock */}
          <mesh
            geometry={UNIT_CYL_GEO}
            position={[-clearSpan / 2 - 0.24, 0.55, frameDepth * 0.72]}
            scale={[0.16, 1.1, 0.16]}
          >
            <meshStandardMaterial color="#facc15" roughness={0.4} metalness={0.35} />
          </mesh>
          <mesh
            geometry={UNIT_CYL_GEO}
            position={[clearSpan / 2 + 0.24, 0.55, frameDepth * 0.72]}
            scale={[0.16, 1.1, 0.16]}
          >
            <meshStandardMaterial color="#facc15" roughness={0.4} metalness={0.35} />
          </mesh>
        </>
      ) : (
        <>
          {/* Industrial personnel door leaf (slightly ajar look with vision glass & steel threshold) */}
          <mesh position={[0, doorH / 2, 0]}>
            <boxGeometry args={[clearSpan - 0.14, doorH - 0.08, 0.08]} />
            <meshStandardMaterial
              color={isSelected ? '#fbbf24' : '#64748b'}
              roughness={0.45}
              metalness={0.5}
            />
          </mesh>
          <mesh position={[0, doorH * 0.68, 0]}>
            <boxGeometry args={[clearSpan * 0.42, doorH * 0.28, 0.11]} />
            <meshStandardMaterial color="#7dd3fc" roughness={0.18} metalness={0.3} />
          </mesh>
        </>
      )}
    </group>
  );
};

const BuildingWall3D: React.FC<{
  obj: LayoutObject;
  effHeight: number;
  doors: DoorCutoutCandidate[];
  isSelected: boolean;
  isSoftwareGl: boolean;
  onSelect: (e: ThreeEvent<MouseEvent>) => void;
}> = ({ obj, effHeight, doors, isSelected, isSoftwareGl, onSelect }) => {
  const rotRad = -(obj.rotation * Math.PI) / 180;
  const thickness = Math.max(0.18, obj.width);

  const panels = useMemo(() => {
    const r = (obj.rotation * Math.PI) / 180;
    const ux = Math.cos(r);
    const uy = Math.sin(r);
    const half = obj.length / 2;
    const x1 = obj.x - ux * half;
    const y1 = obj.y - uy * half;
    const x2 = obj.x + ux * half;
    const y2 = obj.y + uy * half;
    const openings = computeWallOpeningsForSegment(x1, y1, x2, y2, doors);
    return buildWallPanelsWithOpenings(obj.length, effHeight, openings).map((sp) => ({
      ...sp,
      localX: sp.tCenter - half,
      yCenter: sp.yBottom + sp.height / 2,
    }));
  }, [obj.x, obj.y, obj.length, obj.rotation, effHeight, doors]);

  return (
    <group position={[obj.x, obj.z, obj.y]} rotation={[0, rotRad, 0]} onClick={onSelect}>
      {panels.map((p, idx) => (
        <group key={`bwp-${idx}`} position={[p.localX, 0, 0]}>
          <mesh position={[0, p.yCenter, 0]} castShadow={!isSoftwareGl} receiveShadow={!isSoftwareGl}>
            <boxGeometry args={[p.length, p.height, thickness]} />
            <meshStandardMaterial color={isSelected ? '#fbbf24' : '#e2e8f0'} roughness={0.68} metalness={0.12} />
          </mesh>
          {!p.isHeader && (
            <mesh position={[0, 0.14, 0]}>
              <boxGeometry args={[p.length + 0.02, 0.28, Math.max(0.22, thickness + 0.04)]} />
              <meshStandardMaterial color="#475569" roughness={0.6} metalness={0.3} />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
};

// --- Main Object Dispatcher ---

const WarehouseObject3D: React.FC<{
  obj: LayoutObject;
  floorDoors: DoorCutoutCandidate[];
  isSelected: boolean;
  onSelect: (obj: LayoutObject) => void;
  sectionHeight: number;
  visualStyle: VisualStyle3D;
  textures: Warehouse3DTextures;
  customerColor?: string;
  isSoftwareGl: boolean;
}> = ({
  obj,
  floorDoors,
  isSelected,
  onSelect,
  sectionHeight,
  visualStyle,
  textures,
  customerColor,
  isSoftwareGl,
}) => {
  if (obj.visible === false) return null;

  const effHeight = Math.min(obj.height, Math.max(0.1, sectionHeight - obj.z));
  const rotRad = -(obj.rotation * Math.PI) / 180;
  const statusColor = STATUS_HEX[obj.status] || '#16a34a';

  const handleSelect = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onSelect(obj);
  };

  // Dedicated semi-realistic models (BOTH rectangle and custom polygon storage footprints supported!)
  if (obj.objectType === 'spr_rack' || obj.objectType === 'double_rack' || obj.objectType === 'rack_array') {
    return (
      <SprRack3D
        obj={obj}
        effHeight={effHeight}
        isSelected={isSelected}
        visualStyle={visualStyle}
        textures={textures}
        isSoftwareGl={isSoftwareGl}
        onSelect={onSelect}
      />
    );
  }

  if (obj.objectType === 'floor_stacking') {
    return (
      <FloorStacking3D
        obj={obj}
        effHeight={effHeight}
        isSelected={isSelected}
        visualStyle={visualStyle}
        textures={textures}
        isSoftwareGl={isSoftwareGl}
        onSelect={onSelect}
      />
    );
  }

  if (obj.objectType === 'nestainer') {
    return (
      <Nestainer3D
        obj={obj}
        effHeight={effHeight}
        isSelected={isSelected}
        visualStyle={visualStyle}
        textures={textures}
        isSoftwareGl={isSoftwareGl}
        onSelect={onSelect}
      />
    );
  }

  if (obj.objectType === 'steel_shelving') {
    return (
      <SteelShelving3D
        obj={obj}
        effHeight={effHeight}
        isSelected={isSelected}
        visualStyle={visualStyle}
        textures={textures}
        isSoftwareGl={isSoftwareGl}
        onSelect={onSelect}
      />
    );
  }

  if (obj.objectType === 'mezzanine_type1' || obj.objectType === 'mezzanine_type2') {
    return (
      <Mezzanine3D
        obj={obj}
        sectionHeight={sectionHeight}
        isSelected={isSelected}
        textures={textures}
        isSoftwareGl={isSoftwareGl}
        onSelect={onSelect}
      />
    );
  }

  if (
    obj.objectType === 'office' ||
    obj.objectType === 'ac_room' ||
    obj.objectType === 'kantin' ||
    obj.objectType === 'toilet' ||
    obj.objectType === 'maintenance'
  ) {
    return (
      <Room3D
        obj={obj}
        effHeight={effHeight}
        sectionHeight={sectionHeight}
        doors={floorDoors}
        isSelected={isSelected}
        textures={textures}
        isSoftwareGl={isSoftwareGl}
        onSelect={onSelect}
      />
    );
  }

  if (obj.objectType === 'stairs') {
    return <Stairs3D obj={obj} effHeight={effHeight} isSelected={isSelected} onSelect={onSelect} />;
  }

  if (obj.objectType.startsWith('column_')) {
    return (
      <Column3D
        obj={obj}
        effHeight={effHeight}
        isSelected={isSelected}
        textures={textures}
        isSoftwareGl={isSoftwareGl}
        onSelect={onSelect}
      />
    );
  }

  if (obj.objectType === 'loading_door' || obj.objectType === 'door') {
    return (
      <LoadingDoor3D
        obj={obj}
        effHeight={effHeight}
        isSelected={isSelected}
        textures={textures}
        onSelect={onSelect}
      />
    );
  }

  if (obj.objectType === 'building_wall') {
    return (
      <BuildingWall3D
        obj={obj}
        effHeight={effHeight}
        doors={floorDoors}
        isSelected={isSelected}
        isSoftwareGl={isSoftwareGl}
        onSelect={handleSelect}
      />
    );
  }

  if (obj.objectType === 'fire_equipment') {
    return (
      <group position={[obj.x, obj.z, obj.y]} rotation={[0, rotRad, 0]} onClick={handleSelect}>
        <mesh position={[0, 0.02, 0]}>
          <boxGeometry args={[Math.max(1.0, obj.length), 0.03, Math.max(1.0, obj.width)]} />
          <meshStandardMaterial color="#ef4444" roughness={0.7} />
        </mesh>
        <mesh position={[0, 0.72, 0]} castShadow={!isSoftwareGl}>
          <boxGeometry args={[0.55, 1.35, 0.36]} />
          <meshStandardMaterial color={isSelected ? '#fbbf24' : '#dc2626'} roughness={0.35} metalness={0.45} />
        </mesh>
      </group>
    );
  }

  // Dedicated Customer Lease Zone (translucent floor boundary + corner posts so inside objects stay unobstructed)
  if (obj.objectType === 'customer_area') {
    const zoneColor = isSelected ? '#f59e0b' : visualStyle === 'status' ? statusColor : customerColor || '#2563eb';
    if (obj.geometryType === 'polygon' && obj.polygonPoints && obj.polygonPoints.length >= 3) {
      return (
        <PolygonZone3D
          points={obj.polygonPoints}
          z={obj.z + 0.012}
          depth={0.025}
          color={zoneColor}
          opacity={0.18}
          onClick={handleSelect}
        />
      );
    }
    const postH = 0.75;
    return (
      <group position={[obj.x, obj.z, obj.y]} rotation={[0, rotRad, 0]} onClick={handleSelect}>
        <mesh position={[0, 0.014, 0]}>
          <boxGeometry args={[obj.length, 0.016, obj.width]} />
          <meshStandardMaterial
            color={zoneColor}
            transparent
            opacity={0.16}
            roughness={0.85}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
          />
        </mesh>
        {/* Crisp Painted Perimeter Border Strips */}
        <mesh position={[0, 0.024, -obj.width / 2 + 0.06]}>
          <boxGeometry args={[obj.length, 0.02, 0.12]} />
          <meshStandardMaterial color={zoneColor} roughness={0.5} />
        </mesh>
        <mesh position={[0, 0.024, obj.width / 2 - 0.06]}>
          <boxGeometry args={[obj.length, 0.02, 0.12]} />
          <meshStandardMaterial color={zoneColor} roughness={0.5} />
        </mesh>
        <mesh position={[-obj.length / 2 + 0.06, 0.024, 0]}>
          <boxGeometry args={[0.12, 0.02, obj.width]} />
          <meshStandardMaterial color={zoneColor} roughness={0.5} />
        </mesh>
        <mesh position={[obj.length / 2 - 0.06, 0.024, 0]}>
          <boxGeometry args={[0.12, 0.02, obj.width]} />
          <meshStandardMaterial color={zoneColor} roughness={0.5} />
        </mesh>
        {/* Subtle Corner Boundary Stanchions */}
        {[
          [-obj.length / 2 + 0.08, -obj.width / 2 + 0.08],
          [obj.length / 2 - 0.08, -obj.width / 2 + 0.08],
          [-obj.length / 2 + 0.08, obj.width / 2 - 0.08],
          [obj.length / 2 - 0.08, obj.width / 2 - 0.08],
        ].map(([cx, cz], idx) => (
          <mesh key={`czpost-${idx}`} geometry={UNIT_CYL_GEO} position={[cx, postH / 2, cz]} scale={[0.1, postH, 0.1]}>
            <meshStandardMaterial color={zoneColor} roughness={0.4} metalness={0.45} />
          </mesh>
        ))}
      </group>
    );
  }

  // Custom polygon footprint fallback (e.g. polygon floor stacking, polygon aisles, polygon staging)
  if (obj.geometryType === 'polygon' && obj.polygonPoints && obj.polygonPoints.length >= 3) {
    const isFlatPoly = obj.height < 0.35;
    const polyColor = isSelected
      ? '#f59e0b'
      : visualStyle === 'status'
      ? statusColor
      : obj.objectType === 'pedestrian_path'
      ? '#16a34a'
      : obj.objectType.endsWith('_aisle')
      ? '#64748b'
      : '#94a3b8';

    return (
      <PolygonZone3D
        points={obj.polygonPoints}
        z={obj.z + 0.02}
        depth={isFlatPoly ? 0.04 : Math.max(0.12, effHeight)}
        color={polyColor}
        opacity={isFlatPoly ? 0.88 : 0.82}
        onClick={handleSelect}
      />
    );
  }

  // Textured Flat Architectural Zones (Aisles, Pedestrian Paths, Staging, Inbound/Outbound, Restricted, Void)
  const isTurning = obj.objectType === 'forklift_aisle';
  const isAisle =
    obj.objectType === 'reach_truck_aisle' ||
    obj.objectType === 'counterbalance_aisle' ||
    obj.objectType === 'hand_pallet_aisle' ||
    obj.objectType === 'hand_trolley_aisle';
  const isPedestrian = obj.objectType === 'pedestrian_path';
  const isRestricted = obj.objectType === 'restricted_area';
  const isVoid = obj.objectType === 'void_exclusion';
  const isOpZone =
    obj.objectType === 'staging_area' ||
    obj.objectType === 'inbound' ||
    obj.objectType === 'outbound' ||
    obj.objectType === 'loading_area' ||
    obj.objectType === 'unloading_area' ||
    obj.objectType === 'packing_area' ||
    obj.objectType === 'parking';

  if (isAisle || isPedestrian || isTurning || isRestricted || isVoid || isOpZone || obj.height < 0.35) {
    const yLift = isPedestrian ? 0.032 : isAisle ? 0.026 : 0.022;
    const zoneMap = isPedestrian
      ? textures.pedestrianMap
      : isAisle
      ? textures.aisleLaneMap
      : isRestricted
      ? textures.hazardStripeMap
      : isOpZone
      ? textures.stagingBayMap
      : undefined;

    // Align lane texture along the longer edge
    const rotateLaneQuarter = (isAisle || isPedestrian) && obj.width > obj.length;
    const boxL = rotateLaneQuarter ? obj.width : obj.length;
    const boxW = rotateLaneQuarter ? obj.length : obj.width;

    let tint = '#ffffff';
    if (isSelected) tint = '#fde047';
    else if (visualStyle === 'status' && !isPedestrian && !isVoid) tint = statusColor;
    else if (isVoid) tint = '#1e293b';
    else if (obj.objectType === 'inbound' || obj.objectType === 'unloading_area') tint = '#dbeafe';
    else if (obj.objectType === 'outbound' || obj.objectType === 'loading_area') tint = '#ffedd5';
    else if (obj.objectType === 'packing_area') tint = '#e0e7ff';
    else if (obj.objectType === 'parking') tint = '#cbd5e1';
    else if (isTurning) tint = '#64748b';

    return (
      <group
        position={[obj.x, obj.z, obj.y]}
        rotation={[0, rotRad + (rotateLaneQuarter ? Math.PI / 2 : 0), 0]}
        onClick={handleSelect}
      >
        <mesh position={[0, yLift, 0]} receiveShadow={!isSoftwareGl}>
          <boxGeometry args={[boxL, 0.025, boxW]} />
          <meshStandardMaterial
            map={zoneMap}
            color={tint}
            roughness={isAisle ? 0.65 : 0.78}
            metalness={0.08}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-2}
          />
        </mesh>
        {isTurning && (
          <mesh position={[0, yLift + 0.018, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[Math.min(boxL, boxW) * 0.34, Math.min(boxL, boxW) * 0.42, 24]} />
            <meshStandardMaterial color="#facc15" roughness={0.5} side={THREE.DoubleSide} />
          </mesh>
        )}
      </group>
    );
  }

  // Generic extruded solid fallback
  return (
    <mesh
      position={[obj.x, obj.z + effHeight / 2, obj.y]}
      rotation={[0, rotRad, 0]}
      castShadow={!isSoftwareGl}
      receiveShadow={!isSoftwareGl}
      onClick={handleSelect}
    >
      <boxGeometry args={[obj.length, effHeight, obj.width]} />
      <meshStandardMaterial
        color={isSelected ? '#f59e0b' : statusColor}
        roughness={0.62}
        metalness={0.18}
      />
    </mesh>
  );
};

const PolygonZone3D: React.FC<{
  points: Point2D[];
  z: number;
  depth: number;
  color: string;
  opacity: number;
  onClick: (e: ThreeEvent<MouseEvent>) => void;
}> = ({ points, z, depth, color, opacity, onClick }) => {
  const geo = useMemo(() => {
    const shape = new THREE.Shape();
    points.forEach(([px, py], i) => {
      if (i === 0) shape.moveTo(px, -py);
      else shape.lineTo(px, -py);
    });
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    return g;
  }, [points, depth]);

  useEffect(() => {
    return () => geo.dispose();
  }, [geo]);

  return (
    <mesh geometry={geo} position={[0, z, 0]} onClick={onClick}>
      <meshStandardMaterial
        color={color}
        transparent={opacity < 1}
        opacity={opacity}
        roughness={0.7}
        metalness={0.1}
        depthWrite={opacity >= 0.5}
      />
    </mesh>
  );
};

// --- Main 3D Viewer Page ---

export interface Viewer3DSimulationOverride {
  floor: Floor;
  buildingFloors: Floor[];
  objects: LayoutObject[];
  canEdit: boolean;
  embedded?: boolean;
  bannerLabel?: string;
  onOpen2DView: () => void;
  onOpenEditor: () => void;
}

export const WarehouseViewer3D: React.FC<{
  simulationOverride?: Viewer3DSimulationOverride;
}> = ({ simulationOverride }) => {
  const {
    language,
    sites,
    floors,
    selectedSiteId,
    selectedWarehouseId,
    selectedFloorId,
    setSelectedFloorId,
    selectedBuildingId,
    layoutObjects,
    customers,
    permissions,
    setActiveModule,
    initializeDefaultFloorForSite,
  } = useApp();

  const isSoftwareGl = useMemo(() => detectSoftwareWebGL(), []);
  const textures = useMemo(() => getWarehouse3DTextures(isSoftwareGl ? 1 : 4), [isSoftwareGl]);

  const activeFloor = useMemo(
    () =>
      simulationOverride?.floor ??
      resolveScopedFloor(floors, selectedSiteId, selectedWarehouseId, selectedFloorId),
    [simulationOverride?.floor, floors, selectedSiteId, selectedWarehouseId, selectedFloorId]
  );
  const buildingFloors = useMemo(
    () =>
      simulationOverride?.buildingFloors ??
      floors.filter((f) => f.buildingId === (activeFloor?.buildingId || selectedBuildingId)),
    [simulationOverride?.buildingFloors, floors, activeFloor?.buildingId, selectedBuildingId]
  );
  const effectiveObjects = useMemo(() => {
    if (!simulationOverride) return layoutObjects;
    const simFloorId = simulationOverride.floor.id;
    const otherBuildingFloorObjects = layoutObjects.filter((o) => o.floorId !== simFloorId);
    return [...otherBuildingFloorObjects, ...simulationOverride.objects];
  }, [simulationOverride, layoutObjects]);

  const maxFloorHeight = useMemo(() => {
    const floorIds = new Set(buildingFloors.map((f) => f.id));
    const maxObjTop = effectiveObjects
      .filter((o) => floorIds.has(o.floorId))
      .map((o) => Math.ceil((o.z || 0) + Math.max(o.height || 0, o.properties.mezzanine?.frameHeight || 0) + 1.5));
    return Math.max(
      15,
      ...buildingFloors.map((f) => Math.ceil((f.elevation || 0) + (f.height || 12))),
      ...maxObjTop
    );
  }, [buildingFloors, effectiveObjects]);

  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('isometric');
  const [visualStyle, setVisualStyle] = useState<VisualStyle3D>('realistic');
  const [lightingMode, setLightingMode] = useState<LightingMode3D>('day');
  const [showWalls, setShowWalls] = useState(true);
  const [showRoof, setShowRoof] = useState(false);
  const [multiFloorMode, setMultiFloorMode] = useState(DEFAULT_3D_MULTI_FLOOR_MODE);
  const [sectionHeight, setSectionHeight] = useState(maxFloorHeight);
  const [selectedObj, setSelectedObj] = useState<LayoutObject | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [initializingFloor, setInitializingFloor] = useState(false);
  const [exportTrigger, setExportTrigger] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSectionHeight((prev) => (prev < maxFloorHeight && prev >= 14 ? maxFloorHeight : prev));
  }, [maxFloorHeight]);

  const { displayedFloors, displayedObjects } = useMemo(
    () => resolveDisplayed3DScope(buildingFloors, activeFloor, effectiveObjects, multiFloorMode),
    [buildingFloors, activeFloor, effectiveObjects, multiFloorMode]
  );

  // Group doors & rolling doors per floor so exterior perimeter walls and interior partitions auto-cut cleanly
  const doorsByFloor = useMemo(() => {
    const map = new Map<string, DoorCutoutCandidate[]>();
    for (const o of displayedObjects) {
      if (o.visible === false) continue;
      if (o.objectType !== 'loading_door' && o.objectType !== 'door') continue;
      const list = map.get(o.floorId) || [];
      list.push({
        x: o.x,
        y: o.y,
        z: o.z,
        length: o.length,
        width: o.width,
        height: o.height,
        rotation: o.rotation,
        objectType: o.objectType,
      });
      map.set(o.floorId, list);
    }
    return map;
  }, [displayedObjects]);

  const customerColorMap = useMemo(() => {
    const map = new Map<string, string>();
    customers.forEach((c, idx) => map.set(c.id, CUSTOMER_PALETTE[idx % CUSTOMER_PALETTE.length]));
    return map;
  }, [customers]);

  const { center, span } = useMemo(() => {
    const pts: Point2D[] = activeFloor?.boundary || [
      [0, 0],
      [50, 0],
      [50, 40],
      [0, 40],
    ];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    return {
      center: [(minX + maxX) / 2, 0, (minY + maxY) / 2] as [number, number, number],
      span: Math.max(maxX - minX, maxY - minY),
    };
  }, [activeFloor]);

  if (!activeFloor) {
    const activeSite = sites.find((s) => s.id === selectedSiteId);
    const handleQuickInit = async () => {
      if (!selectedSiteId || initializingFloor) return;
      setInitializingFloor(true);
      try {
        await initializeDefaultFloorForSite(selectedSiteId);
      } finally {
        setInitializingFloor(false);
      }
    };
    return (
      <div className="p-8 text-center max-w-lg mx-auto mt-10 bg-white border border-slate-200 rounded-xl shadow-sm">
        <div className="text-base font-bold text-slate-900">
          {language === 'id'
            ? 'Belum ada geometri lantai untuk Site / Warehouse ini.'
            : 'No floor geometry configured for the selected Site / Warehouse.'}
        </div>
        <div className="text-xs text-slate-500 mt-2">
          {language === 'id'
            ? `Buat Warehouse, Gedung, dan Lantai Dasar otomatis untuk ${activeSite ? `${activeSite.code} · ${activeSite.name}` : 'site ini'}, atau atur manual di menu Sites, Warehouses & Buildings.`
            : `Create a default Warehouse, Building, and Ground Floor for ${activeSite ? `${activeSite.code} · ${activeSite.name}` : 'this site'}, or configure manually under Sites, Warehouses & Buildings.`}
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {permissions.canEditLayout && selectedSiteId && (
            <button
              type="button"
              disabled={initializingFloor}
              onClick={handleQuickInit}
              data-testid="btn-viewer3d-quick-init-floor"
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {initializingFloor
                ? language === 'id'
                  ? 'Membuat Lantai Dasar...'
                  : 'Creating Ground Floor...'
                : language === 'id'
                  ? 'Buat Warehouse & Lantai Dasar (50×35m)'
                  : 'Create Default Warehouse & Ground Floor (50×35m)'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveModule('facilities')}
            data-testid="btn-viewer3d-open-facilities-empty"
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800"
          >
            {language === 'id' ? 'Buka Facility Management' : 'Open Facility Management'}
          </button>
        </div>
      </div>
    );
  }

  const isDay = lightingMode === 'day';
  const skyHex = isDay ? '#d8e3ee' : '#0f172a';
  const repaintKey = `${visualStyle}-${lightingMode}-${showWalls}-${showRoof}-${multiFloorMode}-${sectionHeight}-${selectedObj?.id || ''}-${displayedObjects.length}`;

  const hudSurface = isDay
    ? 'bg-white/95 border-slate-300 text-slate-900 shadow-sm'
    : 'bg-slate-900/95 border-slate-700 text-slate-100';
  const hudBtn = isDay
    ? 'bg-white/95 text-slate-800 border-slate-300 hover:bg-slate-100 shadow-sm'
    : 'bg-slate-900/95 text-slate-100 border-slate-700 hover:bg-slate-800';

  const viewportHeightClass = isFullscreen
    ? 'fixed inset-0 z-50 h-screen'
    : simulationOverride?.embedded
      ? 'h-full min-h-[480px] lg:min-h-0'
      : 'h-[calc(100dvh-56px)] min-h-[540px]';

  const canOpenEditor = simulationOverride ? simulationOverride.canEdit : permissions.canEditLayout;

  return (
    <div
      ref={containerRef}
      data-testid={simulationOverride ? 'simulation-viewer-3d-root' : 'viewer-3d-root'}
      className={`relative w-full ${viewportHeightClass} ${
        isDay ? 'bg-[#d8e3ee]' : 'bg-slate-950'
      } overflow-hidden`}
    >
      {/* Top-Left Minimal Spec Header */}
      <div className={`absolute top-4 left-4 z-10 border rounded-md px-3.5 py-2 pointer-events-auto ${hudSurface}`}>
        <div className="text-xs font-semibold">
          {simulationOverride?.bannerLabel
            ? simulationOverride.bannerLabel
            : `${activeFloor.name} — ${t(language, 'modViewer3D')}`}
        </div>
        <div
          className={`text-[11px] font-mono tabular-nums mt-0.5 ${
            isDay ? 'text-slate-600' : 'text-slate-400'
          }`}
        >
          {displayedObjects.length} {t(language, 'viewer2DObjectsCount')} · {displayedFloors.length}{' '}
          {language === 'id' ? 'Lantai' : 'Floor(s)'} · {activeFloor.height}m
        </div>
      </div>

      {/* Top-Right Quick Actions */}
      <div className="absolute top-4 right-4 z-10 flex items-center gap-2">
        <button
          type="button"
          onClick={() =>
            simulationOverride ? simulationOverride.onOpen2DView() : setActiveModule('viewer_2d')
          }
          className={`px-3 py-1.5 text-xs font-medium border rounded-md flex items-center gap-1.5 ${hudBtn}`}
        >
          <MapIcon className="w-3.5 h-3.5" />
          <span>{t(language, 'btn2DView')}</span>
        </button>
        {canOpenEditor && (
          <button
            type="button"
            onClick={() =>
              simulationOverride ? simulationOverride.onOpenEditor() : setActiveModule('layout_editor')
            }
            className={`px-3 py-1.5 text-xs font-medium border rounded-md flex items-center gap-1.5 ${hudBtn}`}
          >
            <PencilRuler className="w-3.5 h-3.5" />
            <span>{t(language, 'btnEditLayout')}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setExportTrigger((n) => n + 1)}
          className={`px-3 py-1.5 text-xs font-medium border rounded-md flex items-center gap-1.5 ${hudBtn}`}
        >
          <Download className="w-3.5 h-3.5" />
          <span>PNG</span>
        </button>
        <button
          type="button"
          aria-label="Toggle Fullscreen"
          onClick={() => setIsFullscreen((f) => !f)}
          className={`p-2 border rounded-md ${hudBtn}`}
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      </div>

      {/* Interactive R3F 3D Canvas — Demand-rendered & instanced for silky performance */}
      <Canvas
        frameloop="demand"
        dpr={isSoftwareGl ? 1 : [1, 1.5]}
        shadows={!isSoftwareGl}
        gl={{ antialias: !isSoftwareGl, powerPreference: 'high-performance', preserveDrawingBuffer: true }}
        camera={{ fov: 44, near: 0.25, far: 1200, position: [center[0] + 55, 42, center[2] + 55] }}
        onPointerMissed={() => setSelectedObj(null)}
      >
        <color attach="background" args={[skyHex]} />
        <fog attach="fog" args={[skyHex, Math.max(140, span * 1.6), Math.max(380, span * 4.2)]} />

        {/* Architectural Industrial Daylight / Night Illumination */}
        <hemisphereLight
          args={isDay ? ['#f0f9ff', '#94a3b8', 0.95] : ['#93c5fd', '#1e293b', 0.65]}
        />
        <directionalLight
          position={[center[0] + span * 0.65, Math.max(45, span * 0.72), center[2] + span * 0.52]}
          intensity={isDay ? 1.35 : 1.1}
          color={isDay ? '#fff8eb' : '#e0f2fe'}
          castShadow={!isSoftwareGl}
          shadow-mapSize={[1024, 1024]}
          shadow-camera-left={-span * 0.85}
          shadow-camera-right={span * 0.85}
          shadow-camera-top={span * 0.85}
          shadow-camera-bottom={-span * 0.85}
          shadow-camera-near={5}
          shadow-camera-far={span * 3 + 120}
          shadow-bias={-0.0005}
        />
        <directionalLight
          position={[center[0] - span * 0.55, 28, center[2] - span * 0.45]}
          intensity={isDay ? 0.42 : 0.35}
          color="#bae6fd"
        />

        <StudioEnvironment
          cameraPreset={cameraPreset}
          center={center}
          span={span}
          exportTrigger={exportTrigger}
          floorName={activeFloor.name}
          lightingMode={lightingMode}
          repaintKey={repaintKey}
        />

        <OrbitControls
          makeDefault
          target={center}
          enableDamping={!isSoftwareGl}
          maxPolarAngle={Math.PI / 2 - 0.02}
          maxDistance={Math.max(220, span * 2.6)}
        />

        {displayedFloors.map((flr, idx) => (
          <FloorShell3D
            key={flr.id}
            floor={flr}
            doors={doorsByFloor.get(flr.id) || []}
            textures={textures}
            showWalls={showWalls}
            showRoof={showRoof}
            sectionHeight={sectionHeight}
            lightingMode={lightingMode}
            isBaseFloor={idx === 0}
            isSoftwareGl={isSoftwareGl}
          />
        ))}

        {displayedObjects.map((obj) => (
          <WarehouseObject3D
            key={obj.id}
            obj={obj}
            floorDoors={doorsByFloor.get(obj.floorId) || []}
            isSelected={selectedObj?.id === obj.id}
            onSelect={setSelectedObj}
            sectionHeight={sectionHeight}
            visualStyle={visualStyle}
            textures={textures}
            customerColor={obj.customerId ? customerColorMap.get(obj.customerId) : undefined}
            isSoftwareGl={isSoftwareGl}
          />
        ))}
      </Canvas>

      {/* Collapsible Bottom Control Dock (Never Occludes Center) */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 w-[min(1020px,96vw)] flex flex-col items-center">
        <button
          type="button"
          onClick={() => setDockCollapsed((c) => !c)}
          className={`px-3 py-1 border border-b-0 rounded-t-md text-[11px] font-medium ${
            isDay
              ? 'bg-white/95 border-slate-300 text-slate-700 hover:text-slate-950'
              : 'bg-slate-900/95 border-slate-700 text-slate-300 hover:text-white'
          }`}
        >
          {dockCollapsed ? t(language, 'viewer3DShowControls') : t(language, 'viewer3DHideControls')}
        </button>

        {!dockCollapsed && (
          <div className={`w-full border rounded-lg px-4 py-2.5 text-xs space-y-2 ${hudSurface}`}>
            {selectedObj && (() => {
              let capText = '';
              if (selectedObj.objectType === 'floor_stacking') {
                const polyA =
                  selectedObj.geometryType === 'polygon' && selectedObj.polygonPoints?.length
                    ? polygonArea(selectedObj.polygonPoints)
                    : selectedObj.length * selectedObj.width;
                const m = calculateFloorStackingMetrics(selectedObj, polyA);
                capText = ` · Total: ${m.totalPP} PP · ${t(language, 'occShort')}: ${m.occupiedPP} · Avail: ${m.availablePP}`;
              } else if (
                selectedObj.objectType === 'spr_rack' ||
                selectedObj.objectType === 'double_rack' ||
                selectedObj.objectType === 'rack_array'
              ) {
                const m = calculateSprRackMetrics(selectedObj);
                capText = ` · Total: ${m.totalPP} PP · ${t(language, 'occShort')}: ${m.occupiedPP} · Avail: ${m.availablePP}`;
              } else if (selectedObj.objectType === 'nestainer') {
                const m = calculateNestainerMetrics(selectedObj);
                capText = ` · Total: ${m.totalPP} PP · ${t(language, 'occShort')}: ${m.occupiedPP} · Avail: ${m.availablePP}`;
              }
              const objFloor =
                buildingFloors.find((f) => f.id === selectedObj.floorId) ||
                floors.find((f) => f.id === selectedObj.floorId);
              return (
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 pb-2 border-b text-[11px] ${
                    isDay ? 'border-slate-200' : 'border-slate-800'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`font-semibold ${isDay ? 'text-amber-700' : 'text-amber-300'}`}>
                      {t(language, 'viewer3DSelected')}: {selectedObj.name} ({selectedObj.objectType})
                    </span>
                    {objFloor && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                          isDay ? 'bg-slate-100 text-slate-700' : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {objFloor.name}
                      </span>
                    )}
                    {canOpenEditor && (
                      <button
                        type="button"
                        onClick={() => {
                          if (simulationOverride) {
                            simulationOverride.onOpenEditor();
                          } else {
                            setSelectedFloorId(selectedObj.floorId);
                            setActiveModule('layout_editor');
                          }
                        }}
                        className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-medium"
                      >
                        {language === 'id' ? 'Edit di 2D' : 'Edit in 2D'}
                      </button>
                    )}
                  </div>
                  <div className={`font-mono tabular-nums ${isDay ? 'text-slate-700' : 'text-slate-300'}`}>
                    {t(language, 'viewer3DPos')}: ({selectedObj.x}m, {selectedObj.y}m, Z:{selectedObj.z}m) ·{' '}
                    {t(language, 'viewer3DSize')}: {selectedObj.length}×{selectedObj.width}×{selectedObj.height}m ·{' '}
                    {t(language, 'statusLabel')}: {getStatusLabel(language, selectedObj.status, true)}
                    {capText}
                    {selectedObj.customerId
                      ? ` · ${t(language, 'viewer3DCustomer')}: ${
                          customers.find((c) => c.id === selectedObj.customerId)?.name || selectedObj.customerId
                        }`
                      : ''}
                  </div>
                </div>
              );
            })()}

            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Camera Presets */}
              <div className="flex items-center gap-1">
                <Camera className={`w-3.5 h-3.5 mr-1 ${isDay ? 'text-slate-500' : 'text-slate-400'}`} />
                {(
                  [
                    { key: 'isometric', labelKey: 'camIsometric' },
                    { key: 'top', labelKey: 'camTop' },
                    { key: 'front', labelKey: 'camFront' },
                    { key: 'side', labelKey: 'camSide' },
                    { key: 'walkthrough', labelKey: 'camWalkthrough' },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => setCameraPreset(preset.key)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium ${
                      cameraPreset === preset.key
                        ? 'bg-emerald-600 text-white'
                        : isDay
                        ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {t(language, preset.labelKey)}
                  </button>
                ))}
              </div>

              {/* Visual Style, Lighting, Visibility & Section Controls */}
              <div className="flex flex-wrap items-center gap-1.5">
                {/* Realistic vs Status Mode */}
                <button
                  type="button"
                  data-testid="viewer-3d-style-toggle"
                  onClick={() => setVisualStyle((s) => (s === 'realistic' ? 'status' : 'realistic'))}
                  className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 ${
                    visualStyle === 'realistic'
                      ? 'bg-slate-900 text-white'
                      : 'bg-blue-600 text-white'
                  }`}
                >
                  <Palette className="w-3 h-3" />
                  <span>
                    {visualStyle === 'realistic'
                      ? t(language, 'viewer3DStyleRealistic')
                      : t(language, 'viewer3DStyleStatus')}
                  </span>
                </button>

                {/* Daylight vs Night Toggle */}
                <button
                  type="button"
                  data-testid="viewer-3d-lighting-toggle"
                  onClick={() => setLightingMode((m) => (m === 'day' ? 'night' : 'day'))}
                  className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 ${
                    isDay
                      ? 'bg-amber-100 text-amber-900 hover:bg-amber-200'
                      : 'bg-slate-700 text-sky-200 hover:bg-slate-600'
                  }`}
                >
                  {isDay ? <Sun className="w-3 h-3" /> : <Moon className="w-3 h-3" />}
                  <span>{isDay ? t(language, 'viewer3DDay') : t(language, 'viewer3DNight')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowWalls((w) => !w)}
                  className={`px-2 py-1 rounded text-[11px] flex items-center gap-1 ${
                    showWalls
                      ? isDay
                        ? 'bg-slate-800 text-white'
                        : 'bg-slate-700 text-white'
                      : isDay
                      ? 'bg-slate-100 text-slate-500'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {showWalls ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  <span>{t(language, 'toggleWalls')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowRoof((r) => !r)}
                  className={`px-2 py-1 rounded text-[11px] flex items-center gap-1 ${
                    showRoof
                      ? isDay
                        ? 'bg-slate-800 text-white'
                        : 'bg-slate-700 text-white'
                      : isDay
                      ? 'bg-slate-100 text-slate-500'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {showRoof ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  <span>{t(language, 'toggleRoof')}</span>
                </button>
                {buildingFloors.length > 1 && (
                  <button
                    type="button"
                    data-testid="viewer-3d-multifloor-toggle"
                    onClick={() => setMultiFloorMode((m) => !m)}
                    className={`px-2 py-1 rounded text-[11px] flex items-center gap-1 ${
                      multiFloorMode
                        ? isDay
                          ? 'bg-slate-800 text-white'
                          : 'bg-slate-700 text-white'
                        : isDay
                        ? 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        : 'bg-slate-800 text-slate-400 hover:bg-slate-700'
                    }`}
                  >
                    <Layers className="w-3 h-3" />
                    <span>
                      {t(language, 'toggleAllFloors')} ({buildingFloors.length})
                    </span>
                  </button>
                )}
                <label className={`flex items-center gap-1.5 text-[11px] ${isDay ? 'text-slate-700' : 'text-slate-300'}`}>
                  <span>{t(language, 'sectionCut')}</span>
                  <input
                    type="range"
                    min="1.5"
                    max={String(maxFloorHeight)}
                    step="0.5"
                    value={sectionHeight}
                    onChange={(e) => setSectionHeight(Number(e.target.value))}
                    className="w-20"
                  />
                  <span className="font-mono w-9">{sectionHeight}m</span>
                </label>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
