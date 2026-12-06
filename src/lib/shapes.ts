import type { Point } from './db';

/** Shape recognition for "hold at the end of a stroke to snap". Coordinates are page units. */
export type ShapeKind = 'line' | 'arrow' | 'circle' | 'ellipse' | 'rectangle' | 'triangle';
export interface Shape {
  kind: ShapeKind;
  points: Point[];
}

type P = [number, number];

const d = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function pathLength(pts: P[]) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += d(pts[i - 1], pts[i]);
  return L;
}

function distToSeg(p: P, a: P, b: P) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Ramer–Douglas–Peucker simplification. */
export function simplify(pts: P[], eps: number): P[] {
  if (pts.length < 3) return pts.slice();
  let max = 0;
  let idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const dist = distToSeg(pts[i], pts[0], pts[pts.length - 1]);
    if (dist > max) {
      max = dist;
      idx = i;
    }
  }
  if (max <= eps) return [pts[0], pts[pts.length - 1]];
  const left = simplify(pts.slice(0, idx + 1), eps);
  const right = simplify(pts.slice(idx), eps);
  return left.slice(0, -1).concat(right);
}

/** Evenly spaced points along a polyline, so perfect-freehand draws even, crisp lines. */
function densify(poly: P[], step = 6): Point[] {
  const out: Point[] = [];
  for (let i = 1; i < poly.length; i++) {
    const [a, b] = [poly[i - 1], poly[i]];
    const n = Math.max(1, Math.ceil(d(a, b) / step));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0.5]);
    }
  }
  return out;
}

function ellipsePoints(cx: number, cy: number, rx: number, ry: number, rot = 0): Point[] {
  const n = Math.max(24, Math.ceil(((rx + ry) * Math.PI) / 6));
  const out: Point[] = [];
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI * 2;
    const x = rx * Math.cos(t);
    const y = ry * Math.sin(t);
    out.push([cx + x * c - y * s, cy + x * s + y * c, 0.5]);
  }
  return out;
}

const angleAt = (a: P, b: P, c: P) => {
  const v1 = [a[0] - b[0], a[1] - b[1]];
  const v2 = [c[0] - b[0], c[1] - b[1]];
  const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(v1[0], v1[1]) * Math.hypot(v2[0], v2[1]) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
};

/** Snap near-horizontal / near-vertical lines to the axis. */
function snapAxis(a: P, b: P): P {
  const ang = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  const m = ((ang % 90) + 90) % 90;
  if (m < 6 || m > 84) {
    const horiz = Math.abs(Math.cos((ang * Math.PI) / 180)) > 0.5;
    return horiz ? [b[0], a[1]] : [a[0], b[1]];
  }
  return b;
}

function arrowHead(tail: P, tip: P): P[] {
  const len = d(tail, tip);
  const size = Math.min(40, Math.max(14, len * 0.18));
  const ang = Math.atan2(tip[1] - tail[1], tip[0] - tail[0]);
  const h1: P = [tip[0] - size * Math.cos(ang - 0.45), tip[1] - size * Math.sin(ang - 0.45)];
  const h2: P = [tip[0] - size * Math.cos(ang + 0.45), tip[1] - size * Math.sin(ang + 0.45)];
  return [tail, tip, h1, tip, h2];
}

/** Returns a clean shape for a hand-drawn stroke, or null if it doesn't look like one. */
export function recognizeShape(points: Point[]): Shape | null {
  const pts: P[] = points.map(([x, y]) => [x, y]);
  if (pts.length < 4) return null;
  const L = pathLength(pts);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const w = maxX - minX;
  const h = maxY - minY;
  const diag = Math.hypot(w, h);
  if (diag < 20) return null;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const closed = d(first, last) < Math.max(0.18 * L, 12) && L > diag * 1.5;

  if (!closed) {
    // Straight line?
    let maxDev = 0;
    for (const p of pts) maxDev = Math.max(maxDev, distToSeg(p, first, last));
    if (maxDev < Math.max(0.05 * L, 4) && d(first, last) > 0.85 * L) {
      return { kind: 'line', points: densify([first, snapAxis(first, last)]) };
    }
    // Arrow drawn in one stroke: a long shaft, then a short hook back from the tip.
    const s = simplify(pts, diag * 0.06);
    if (s.length >= 3 && s.length <= 5) {
      const shaft = d(s[0], s[1]);
      const hook = d(s[1], s[2]);
      if (shaft > 40 && hook < shaft * 0.5 && hook > shaft * 0.05 && angleAt(s[0], s[1], s[2]) < 70) {
        const tip = snapAxis(s[0], s[1]);
        return { kind: 'arrow', points: densify(arrowHead(s[0], tip)) };
      }
    }
    return null;
  }

  // Closed shapes: count corners on the simplified outline.
  const loop = pts.slice();
  loop[loop.length - 1] = loop[0];
  const s = simplify(loop, diag * 0.09);
  // Merge the start/end point into one corner.
  const corners = s.slice(0, -1);
  if (corners.length >= 3) {
    // Drop corners that are nearly straight.
    const real = corners.filter((c, i) => angleAt(corners[(i - 1 + corners.length) % corners.length], c, corners[(i + 1) % corners.length]) < 150);
    if (real.length === 3) {
      return { kind: 'triangle', points: densify([...real, real[0]]) };
    }
    if (real.length === 4) {
      const angles = real.map((c, i) => angleAt(real[(i + 3) % 4], c, real[(i + 1) % 4]));
      if (angles.every((a) => Math.abs(a - 90) < 25)) {
        // Mostly axis-aligned rectangles snap to the bounding box.
        const e0 = Math.atan2(real[1][1] - real[0][1], real[1][0] - real[0][0]);
        const m = (((e0 * 180) / Math.PI) % 90 + 90) % 90;
        if (m < 12 || m > 78) {
          return {
            kind: 'rectangle',
            points: densify([[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY], [minX, minY]]),
          };
        }
        return { kind: 'rectangle', points: densify([...real, real[0]]) };
      }
    }
  }

  // Ellipse: points should sit close to the ellipse inscribed in the bounding box.
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = w / 2;
  const ry = h / 2;
  if (rx < 8 || ry < 8) return null;
  let err = 0;
  for (const [x, y] of pts) err += Math.abs(Math.hypot((x - cx) / rx, (y - cy) / ry) - 1);
  err /= pts.length;
  if (err < 0.14) {
    const round = Math.min(rx, ry) / Math.max(rx, ry) > 0.85;
    const r = (rx + ry) / 2;
    return round ? { kind: 'circle', points: ellipsePoints(cx, cy, r, r) } : { kind: 'ellipse', points: ellipsePoints(cx, cy, rx, ry) };
  }
  return null;
}
