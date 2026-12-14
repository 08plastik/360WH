import { BBox2D, bboxesOverlap, computeBBox, objectToPolygon } from '../engine/geometry';
import { LayoutObject, Point2D } from '../types/warehouse';

export interface MarqueeRect extends BBox2D {
  width: number;
  height: number;
}

export function normalizeMarqueeRect(start: Point2D, end: Point2D): MarqueeRect {
  const minX = Math.min(start[0], end[0]);
  const maxX = Math.max(start[0], end[0]);
  const minY = Math.min(start[1], end[1]);
  const maxY = Math.max(start[1], end[1]);
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function getObjectsInMarquee(
  objects: LayoutObject[],
  rect: BBox2D,
  isHidden?: (obj: LayoutObject) => boolean
): string[] {
  const hitIds: string[] = [];
  for (const obj of objects) {
    if (obj.visible === false) continue;
    if (isHidden && isHidden(obj)) continue;
    const poly = objectToPolygon(obj, 0);
    const bbox = computeBBox(poly);
    if (bboxesOverlap(bbox, rect)) {
      hitIds.push(obj.id);
    }
  }
  return hitIds;
}

export function mergeSelectionIds(
  existingIds: string[],
  hitIds: string[],
  additive: boolean
): string[] {
  if (!additive) return [...hitIds];
  const merged = new Set(existingIds);
  for (const id of hitIds) {
    merged.add(id);
  }
  return Array.from(merged);
}

export function applyDeltaToObjects(
  objects: LayoutObject[],
  targetIdSet: ReadonlySet<string>,
  dx: number,
  dy: number
): LayoutObject[] {
  if (dx === 0 && dy === 0) return objects;
  return objects.map((obj) => {
    if (!targetIdSet.has(obj.id) || obj.locked) return obj;
    const movedPts =
      obj.polygonPoints && obj.polygonPoints.length > 0
        ? obj.polygonPoints.map(
            ([px, py]) => [Number((px + dx).toFixed(2)), Number((py + dy).toFixed(2))] as Point2D
          )
        : obj.polygonPoints;
    return {
      ...obj,
      x: Number((obj.x + dx).toFixed(2)),
      y: Number((obj.y + dy).toFixed(2)),
      ...(movedPts ? { polygonPoints: movedPts } : {}),
    };
  });
}

export function computeFitViewTransform(
  boundary: Point2D[],
  viewportWidth: number,
  viewportHeight: number,
  pxPerMeter: number,
  paddingPx = 48
): { zoom: number; pan: { x: number; y: number } } {
  if (boundary.length === 0 || viewportWidth <= 0 || viewportHeight <= 0 || pxPerMeter <= 0) {
    return { zoom: 0.72, pan: { x: 28, y: 36 } };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of boundary) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const spanW = Math.max(1, maxX - minX);
  const spanH = Math.max(1, maxY - minY);
  const effPad = Math.min(paddingPx, Math.floor(Math.min(viewportWidth, viewportHeight) * 0.08));
  const availW = Math.max(100, viewportWidth - effPad * 2);
  const availH = Math.max(100, viewportHeight - effPad * 2);

  const rawZoom = Math.min(availW / (spanW * pxPerMeter), availH / (spanH * pxPerMeter));
  const zoom = Number(Math.min(3.0, Math.max(0.15, rawZoom)).toFixed(2));

  const scaledW = spanW * pxPerMeter * zoom;
  const scaledH = spanH * pxPerMeter * zoom;
  const panX = Math.round((viewportWidth - scaledW) / 2 - minX * pxPerMeter * zoom);
  const panY = Math.round((viewportHeight - scaledH) / 2 - minY * pxPerMeter * zoom);

  return { zoom, pan: { x: panX, y: panY } };
}
