/**
 * Cartographic Territory Hull & Cluster Banner Renderer
 * Draws smoothed convex-hull archipelago boundaries and classical Cinzel labels
 * around active thinker clusters on the ForceGraph 2D canvas.
 */

import { ClusterComputationResult, ClusterDescriptor, VisualNode } from '../types';
import { GridBounds } from './grid-renderer';

export interface Point2D {
  x: number;
  y: number;
}

export interface ClusterRenderOptions {
  nodes: VisualNode[];
  clusterResult: ClusterComputationResult;
  globalScale: number;
  isLight: boolean;
  viewportBounds?: GridBounds | null;
  focusedClusterId?: string | null;
  hoveredClusterId?: string | null;
  hullPadding?: number;
}

function cross(o: Point2D, a: Point2D, b: Point2D): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/**
 * Computes the 2D convex hull in counter-clockwise order using Andrew's Monotone Chain.
 * Deduplicates identical coordinates and handles collinear inputs safely.
 */
export function computeConvexHull(points: Point2D[]): Point2D[] {
  if (points.length <= 1) return points.map((p) => ({ x: p.x, y: p.y }));

  const sorted = [...points]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));

  // Deduplicate exact points
  const unique: Point2D[] = [];
  for (const p of sorted) {
    const prev = unique[unique.length - 1];
    if (!prev || Math.abs(prev.x - p.x) > 1e-6 || Math.abs(prev.y - p.y) > 1e-6) {
      unique.push({ x: p.x, y: p.y });
    }
  }

  if (unique.length <= 2) return unique;

  const lower: Point2D[] = [];
  for (const p of unique) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: Point2D[] = [];
  for (let i = unique.length - 1; i >= 0; i--) {
    const p = unique[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

/**
 * Expands a convex hull (or 1-2 point degenerate set) outward by `padding` pixels
 * using beveled edge normals so islands maintain generous breathing room around portraits.
 */
export function expandHullPoints(points: Point2D[], padding: number): Point2D[] {
  if (points.length === 0) return [];

  const pad = Math.max(20, padding);

  if (points.length === 1) {
    const { x, y } = points[0];
    const ring: Point2D[] = [];
    const sides = 12;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      ring.push({ x: x + Math.cos(a) * pad, y: y + Math.sin(a) * pad });
    }
    return ring;
  }

  const hull = computeConvexHull(points);
  if (hull.length <= 1) {
    return expandHullPoints(hull, pad);
  }

  if (hull.length === 2) {
    const [a, b] = hull;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    return [
      { x: a.x - ux * pad + nx * pad * 0.7, y: a.y - uy * pad + ny * pad * 0.7 },
      { x: a.x - ux * pad - nx * pad * 0.7, y: a.y - uy * pad - ny * pad * 0.7 },
      { x: b.x + ux * pad - nx * pad * 0.7, y: b.y + uy * pad - ny * pad * 0.7 },
      { x: b.x + ux * pad + nx * pad * 0.7, y: b.y + uy * pad + ny * pad * 0.7 },
    ];
  }

  // Compute outward unit normals for each CCW hull edge and bevel each vertex
  const expanded: Point2D[] = [];
  const n = hull.length;
  for (let i = 0; i < n; i++) {
    const prev = hull[(i - 1 + n) % n];
    const curr = hull[i];
    const next = hull[(i + 1) % n];

    const e1x = curr.x - prev.x;
    const e1y = curr.y - prev.y;
    const l1 = Math.hypot(e1x, e1y) || 1;
    const n1x = e1y / l1;
    const n1y = -e1x / l1;

    const e2x = next.x - curr.x;
    const e2y = next.y - curr.y;
    const l2 = Math.hypot(e2x, e2y) || 1;
    const n2x = e2y / l2;
    const n2y = -e2x / l2;

    expanded.push({ x: curr.x + n1x * pad, y: curr.y + n1y * pad });
    expanded.push({ x: curr.x + n2x * pad, y: curr.y + n2y * pad });
  }

  return expanded;
}

/** Traces a smooth closed quadratic midpoint spline through polygon vertices. */
function traceSmoothClosedPolygon(ctx: CanvasRenderingContext2D, pts: Point2D[]): void {
  if (pts.length < 3) return;
  const last = pts[pts.length - 1];
  const first = pts[0];
  ctx.beginPath();
  ctx.moveTo((last.x + first.x) / 2, (last.y + first.y) / 2);

  for (let i = 0; i < pts.length; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % pts.length];
    const midX = (curr.x + next.x) / 2;
    const midY = (curr.y + next.y) / 2;
    ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
  }
  ctx.closePath();
}

/** Converts a 6-digit hex color to an rgba() string. */
export function hexToRgba(hex: string, alpha: number): string {
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) {
    return `rgba(180, 140, 70, ${alpha})`;
  }
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return `rgba(180, 140, 70, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getBoundsOverlap(
  pts: Point2D[],
  viewport: GridBounds | null | undefined
): boolean {
  if (!viewport) return true;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return !(
    maxX < viewport.minX ||
    minX > viewport.maxX ||
    maxY < viewport.minY ||
    minY > viewport.maxY
  );
}

function drawClusterBanner(
  ctx: CanvasRenderingContext2D,
  cluster: ClusterDescriptor,
  anchorX: number,
  anchorY: number,
  accentHex: string,
  globalScale: number,
  isLight: boolean,
  isEmphasized: boolean
): void {
  const safeScale = Math.max(0.18, Math.min(2.2, globalScale));
  const titleFontSize = Math.max(11 / safeScale, 8);
  const subFontSize = Math.max(8.5 / safeScale, 6);
  const titleText = `${cluster.label.toUpperCase()}  ·  ${cluster.count}`;
  const showSubtitle = Boolean(cluster.subtitle) && globalScale >= 0.35;

  ctx.save();
  ctx.font = `700 ${titleFontSize}px "Cinzel", Georgia, serif`;
  const titleW = ctx.measureText(titleText).width;
  let subW = 0;
  if (showSubtitle && cluster.subtitle) {
    ctx.font = `500 ${subFontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    subW = ctx.measureText(cluster.subtitle).width;
  }

  const padX = 12 / safeScale;
  const padY = 6 / safeScale;
  const boxW = Math.max(titleW, subW) + padX * 2;
  const boxH = titleFontSize + (showSubtitle ? subFontSize + 4 / safeScale : 0) + padY * 2;
  const boxX = anchorX - boxW / 2;
  const boxY = anchorY - boxH - 12 / safeScale;

  // Cartouche pill background
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(boxX, boxY, boxW, boxH, 8 / safeScale);
  } else {
    ctx.rect(boxX, boxY, boxW, boxH);
  }
  ctx.fillStyle = isLight ? 'rgba(255, 253, 250, 0.92)' : 'rgba(20, 18, 15, 0.90)';
  ctx.fill();

  ctx.lineWidth = (isEmphasized ? 1.8 : 1.1) / safeScale;
  ctx.strokeStyle = hexToRgba(accentHex, isEmphasized ? 0.85 : 0.48);
  ctx.stroke();

  // Title text
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `700 ${titleFontSize}px "Cinzel", Georgia, serif`;
  ctx.fillStyle = isLight ? '#1d1813' : '#f4efe6';
  ctx.fillText(titleText, anchorX, boxY + padY);

  // Optional subtitle (date span or domain short tag)
  if (showSubtitle && cluster.subtitle) {
    ctx.font = `500 ${subFontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = accentHex;
    ctx.fillText(cluster.subtitle, anchorX, boxY + padY + titleFontSize + 3 / safeScale);
  }

  ctx.restore();
}

/**
 * Renders soft cartographic territory islands and classical cluster banners
 * in `onRenderFramePre` behind links and portrait medallions.
 */
export function drawClusterTerritories(
  ctx: CanvasRenderingContext2D,
  options: ClusterRenderOptions
): void {
  const {
    nodes,
    clusterResult,
    globalScale,
    isLight,
    viewportBounds,
    focusedClusterId,
    hoveredClusterId,
    hullPadding = 74,
  } = options;

  if (clusterResult.mode === 'chronological' || clusterResult.clusters.length === 0) {
    return;
  }

  // Collect live coordinates grouped by clusterId
  const pointsByCluster = new Map<string, Point2D[]>();
  for (const node of nodes) {
    const cId = clusterResult.nodeToClusterId.get(node.id);
    if (!cId) continue;
    if (typeof node.x !== 'number' || typeof node.y !== 'number') continue;
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) continue;

    if (!pointsByCluster.has(cId)) pointsByCluster.set(cId, []);
    pointsByCluster.get(cId)!.push({ x: node.x, y: node.y });
  }

  ctx.save();
  try {
    for (const cluster of clusterResult.clusters) {
      const pts = pointsByCluster.get(cluster.id);
      if (!pts || pts.length === 0) continue;

      const expanded = expandHullPoints(pts, hullPadding);
      if (expanded.length < 3 || !getBoundsOverlap(expanded, viewportBounds)) {
        continue;
      }

      const accentHex = isLight ? cluster.color : cluster.colorDark;
      const isFocused = focusedClusterId === cluster.id;
      const isHovered = hoveredClusterId === cluster.id;
      const isEmphasized = isFocused || isHovered;

      // 1. Soft translucent archipelago territory fill
      traceSmoothClosedPolygon(ctx, expanded);
      ctx.fillStyle = hexToRgba(
        accentHex,
        isEmphasized ? (isLight ? 0.14 : 0.16) : isLight ? 0.065 : 0.08
      );
      ctx.fill();

      // 2. Cartographic dashed territory border
      const safeScale = Math.max(0.15, globalScale);
      ctx.lineWidth = (isEmphasized ? 2.2 : 1.35) / safeScale;
      ctx.strokeStyle = hexToRgba(
        accentHex,
        isEmphasized ? 0.72 : isLight ? 0.36 : 0.42
      );
      if (typeof ctx.setLineDash === 'function') {
        ctx.setLineDash([8 / safeScale, 5 / safeScale]);
      }
      ctx.stroke();
      if (typeof ctx.setLineDash === 'function') {
        ctx.setLineDash([]);
      }

      // 3. Find top-center anchor of the expanded hull for the classical banner
      let minY = Infinity;
      let sumX = 0;
      for (const p of expanded) {
        if (p.y < minY) minY = p.y;
        sumX += p.x;
      }
      const meanX = sumX / expanded.length;

      drawClusterBanner(
        ctx,
        cluster,
        meanX,
        minY,
        accentHex,
        globalScale,
        isLight,
        isEmphasized
      );
    }
  } finally {
    ctx.restore();
  }
}
