import React, { useMemo } from 'react';
import { calculateFloorStackingMetrics } from '../../engine/capacity';
import { objectToPolygon, polygonArea } from '../../engine/geometry';
import { LayoutObject } from '../../types/warehouse';
import { STATUS_COLORS } from './editorLibrary';
import {
  computeStorageOccupancy2D,
  getArchitecturalStyle2D,
  ObjectArchitecturalDetails2D,
  StorageOccupancyFill2D,
} from './svgVisuals2D';

interface LayoutObjectSvgItemProps {
  obj: LayoutObject;
  isSelected: boolean;
  hasWarning: boolean;
  showDimensions: boolean;
  isPanMode?: boolean;
  onObjectMouseDown: (e: React.MouseEvent<SVGGElement>, obj: LayoutObject) => void;
  onObjectTouchStart?: (e: React.TouchEvent<SVGGElement>, obj: LayoutObject) => void;
}

export const LayoutObjectSvgItem: React.FC<LayoutObjectSvgItemProps> = React.memo(
  ({ obj, isSelected, hasWarning, showDimensions, isPanMode = false, onObjectMouseDown, onObjectTouchStart }) => {
    const statusPalette = STATUS_COLORS[obj.status] || STATUS_COLORS.available;
    const archStyle = getArchitecturalStyle2D(obj.objectType);
    const isLocked = Boolean(obj.locked);
    const isCustomerZone = obj.objectType === 'customer_area';
    const isFloorStacking = obj.objectType === 'floor_stacking';

    const {
      polyPointsStr,
      clearancePointsStr,
      area,
      minX,
      maxX,
      minY,
      maxY,
      badgeX,
      badgeY,
      badgeScale,
      fontSize,
      labelText,
      stackSummary,
    } = useMemo(() => {
      const polyPts = objectToPolygon(obj, 0);
      const computedArea = polygonArea(polyPts);
      const pointsStr = polyPts.map(([x, y]) => `${x},${y}`).join(' ');

      const clearance = obj.properties.column?.clearance;
      const clearanceStr =
        clearance && clearance > 0
          ? objectToPolygon(obj, clearance)
              .map(([x, y]) => `${x},${y}`)
              .join(' ')
          : null;

      let calcMinX = obj.x - obj.length / 2;
      let calcMaxX = obj.x + obj.length / 2;
      let calcMinY = obj.y - obj.width / 2;
      let calcMaxY = obj.y + obj.width / 2;
      if (polyPts.length > 0) {
        calcMinX = Infinity;
        calcMaxX = -Infinity;
        calcMinY = Infinity;
        calcMaxY = -Infinity;
        for (const [px, py] of polyPts) {
          if (px < calcMinX) calcMinX = px;
          if (px > calcMaxX) calcMaxX = px;
          if (py < calcMinY) calcMinY = py;
          if (py > calcMaxY) calcMaxY = py;
        }
      }

      const fSize = Math.min(
        1.05,
        Math.max(0.4, obj.length * 0.11, Math.min(obj.length, obj.width) * 0.18)
      );
      const maxChars = Math.max(5, Math.floor((obj.length * 0.92) / (fSize * 0.56)));
      const text = obj.name.length > maxChars ? `${obj.name.slice(0, maxChars - 1)}…` : obj.name;

      const minSide = Math.min(obj.length, obj.width);
      const bScale = Math.min(1.1, Math.max(0.55, minSide * 0.28));

      let stackText: string | null = null;
      if (obj.objectType === 'floor_stacking') {
        const fsMetrics = calculateFloorStackingMetrics(obj, computedArea);
        const layers = obj.properties.floorStacking?.stackLayers || 3;
        stackText = `${layers}L · ${fsMetrics.occupiedPP}/${fsMetrics.totalPP} PP`;
      } else if (
        obj.objectType === 'spr_rack' ||
        obj.objectType === 'double_rack' ||
        obj.objectType === 'rack_array' ||
        obj.objectType === 'nestainer'
      ) {
        const occ = computeStorageOccupancy2D(obj, computedArea);
        if (occ.totalPP > 0) {
          stackText = `${occ.occupiedPP}/${occ.totalPP} PP`;
        }
      }

      return {
        polyPointsStr: pointsStr,
        clearancePointsStr: clearanceStr,
        area: computedArea,
        minX: calcMinX,
        maxX: calcMaxX,
        minY: calcMinY,
        maxY: calcMaxY,
        badgeX: calcMaxX - bScale * 0.55,
        badgeY: calcMinY + bScale * 0.55,
        badgeScale: bScale,
        fontSize: fSize,
        labelText: text,
        stackSummary: stackText,
      };
    }, [
      obj.x,
      obj.y,
      obj.length,
      obj.width,
      obj.rotation,
      obj.geometryType,
      obj.polygonPoints,
      obj.name,
      obj.objectType,
      obj.properties.column?.clearance,
      obj.properties.floorStacking,
      obj.properties.spr,
      obj.properties.nestainer,
      obj.properties.cargoVisualType,
    ]);

    const strokeColor = hasWarning
      ? '#ea580c'
      : isSelected
        ? isLocked
          ? '#d97706'
          : '#0f172a'
        : isLocked
          ? '#b45309'
          : isCustomerZone
            ? statusPalette.stroke
            : archStyle.stroke;

    const dashPattern = isLocked && !isSelected
      ? '0.35 0.18'
      : isCustomerZone && !isSelected
        ? '0.7 0.35'
        : undefined;

    const baseFill = isCustomerZone ? statusPalette.fill : archStyle.fill;
    const isTinyColumn = obj.objectType.startsWith('column_') && Math.max(obj.length, obj.width) <= 1.2;

    return (
      <g
        data-testid={`layout-obj-${obj.id}`}
        data-object-name={obj.name}
        data-locked={isLocked ? 'true' : 'false'}
        data-selected={isSelected ? 'true' : 'false'}
        onMouseDown={(e) => onObjectMouseDown(e, obj)}
        onTouchStart={onObjectTouchStart ? (e) => onObjectTouchStart(e, obj) : undefined}
        style={{ cursor: isPanMode ? 'inherit' : isLocked ? 'not-allowed' : 'move' }}
      >
        {/* Column clearance halo if applicable */}
        {clearancePointsStr && (
          <polygon
            points={clearancePointsStr}
            fill="rgba(234, 88, 12, 0.08)"
            stroke="#f97316"
            strokeDasharray="0.2 0.2"
            strokeWidth={0.08}
          />
        )}

        {/* Base architectural material fill */}
        <polygon
          points={polyPointsStr}
          fill={baseFill}
          fillOpacity={isCustomerZone ? 0.42 : 0.94}
          stroke={strokeColor}
          strokeWidth={isSelected ? 0.3 : isCustomerZone ? 0.22 : isLocked ? 0.16 : 0.14}
          strokeDasharray={dashPattern}
        />

        {/* Exact occupied cargo vs green available slot boxes for Floor Stacking & Nestainer */}
        {!isCustomerZone && (obj.objectType === 'floor_stacking' || obj.objectType === 'nestainer') ? (
          <StorageOccupancyFill2D
            obj={obj}
            polyPointsStr={polyPointsStr}
            minX={minX}
            maxX={maxX}
            minY={minY}
            maxY={maxY}
            area={area}
            patternOpacity={archStyle.patternOpacity ?? 0.9}
          />
        ) : !isCustomerZone && archStyle.patternId ? (
          <polygon
            points={polyPointsStr}
            fill={`url(#${archStyle.patternId})`}
            fillOpacity={archStyle.patternOpacity ?? 0.85}
            pointerEvents="none"
          />
        ) : null}

        {/* Subtle semantic status wash on steel shelving */}
        {!isCustomerZone && obj.objectType === 'steel_shelving' && (
          <polygon
            points={polyPointsStr}
            fill={statusPalette.fill}
            fillOpacity={0.3}
            pointerEvents="none"
          />
        )}

        {/* Architectural vector accents (rack beams/uprights, exact rack slots, aisle markings, bollards, glazing, stairs) */}
        <ObjectArchitecturalDetails2D obj={obj} statusAccent={statusPalette.stroke} />

        {/* Object Label: top-left corner for customer_area so internal pallets/aisles remain unobstructed */}
        {isCustomerZone ? (
          <text
            x={minX + 0.45}
            y={minY + 0.95}
            fontSize={Math.min(0.92, Math.max(0.5, fontSize * 0.85))}
            textAnchor="start"
            dominantBaseline="central"
            fill="#0f172a"
            stroke="rgba(255,255,255,0.94)"
            strokeWidth={0.28}
            paintOrder="stroke"
            fontWeight="700"
            pointerEvents="none"
          >
            {obj.name} ({area.toFixed(0)} m²)
          </text>
        ) : !isTinyColumn ? (
          <>
            <text
              x={obj.x}
              y={obj.y}
              fontSize={fontSize}
              textAnchor="middle"
              dominantBaseline="central"
              fill="#0f172a"
              stroke="rgba(255,255,255,0.92)"
              strokeWidth={0.26}
              paintOrder="stroke"
              fontWeight="600"
              pointerEvents="none"
            >
              {labelText}
            </text>

            {showDimensions && Math.min(obj.length, obj.width) >= 2.2 && (
              <text
                x={obj.x}
                y={obj.y + 1.15}
                fontSize={0.68}
                textAnchor="middle"
                fill="#334155"
                stroke="rgba(255,255,255,0.92)"
                strokeWidth={0.22}
                paintOrder="stroke"
                fontFamily="JetBrains Mono, monospace"
                pointerEvents="none"
              >
                {obj.length}×{obj.width}m ({area.toFixed(1)}m²)
                {stackSummary ? ` · ${stackSummary}` : ''}
              </text>
            )}
          </>
        ) : null}

        {/* Crisp amber padlock badge when locked */}
        {isLocked && (
          <g
            transform={`translate(${badgeX}, ${badgeY}) scale(${badgeScale})`}
            pointerEvents="none"
            data-testid={`lock-badge-${obj.id}`}
          >
            <circle cx={0} cy={0} r={0.55} fill="#fef3c7" stroke="#d97706" strokeWidth={0.09} />
            <path
              d="M -0.18 -0.05 V -0.2 A 0.18 0.18 0 0 1 0.18 -0.2 V -0.05"
              fill="none"
              stroke="#b45309"
              strokeWidth={0.09}
              strokeLinecap="round"
            />
            <rect
              x={-0.25}
              y={-0.05}
              width={0.5}
              height={0.36}
              rx={0.07}
              fill="#d97706"
            />
          </g>
        )}
      </g>
    );
  }
);

LayoutObjectSvgItem.displayName = 'LayoutObjectSvgItem';

