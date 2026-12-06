import { getStroke } from 'perfect-freehand';
import type { Item, Stroke, Template } from './db';

/** Fixed page size in page units (portrait, roughly A4/Letter proportion). */
export const PAGE_W = 1024;
export const PAGE_H = 1366;
export const LINE_GAP = 40;
export const TEXT_SIZE = 24;
export const TEXT_LINE = 1.3;

export type Rect = { x: number; y: number; w: number; h: number };
type StrokeLike = Pick<Stroke, 'tool' | 'width' | 'points' | 'simulate'>;

// ---------- Rendering ----------

export function outline(s: StrokeLike, last = true) {
  const hl = s.tool === 'highlighter';
  return getStroke(s.points, {
    size: hl ? s.width * 6 : s.width * 2,
    thinning: hl ? 0 : 0.6,
    smoothing: 0.5,
    streamline: hl ? 0.6 : 0.45,
    simulatePressure: hl ? false : !!s.simulate,
    last,
  });
}

/** Convert a perfect-freehand outline to an SVG path using quadratic curves. */
export function outlineToSvg(points: number[][]): string {
  if (!points.length) return '';
  const d: (string | number)[] = ['M', points[0][0], points[0][1], 'Q'];
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    d.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
  }
  d.push('Z');
  return d.join(' ');
}

const pathCache = new WeakMap<object, Path2D>();

function strokePath(s: Stroke) {
  let p = pathCache.get(s);
  if (!p) {
    p = new Path2D(outlineToSvg(outline(s)));
    pathCache.set(s, p);
  }
  return p;
}

function fillStroke(ctx: CanvasRenderingContext2D, s: StrokeLike & { color: string }, path: Path2D) {
  ctx.save();
  ctx.fillStyle = s.color;
  if (s.tool === 'highlighter') {
    ctx.globalAlpha = 0.4;
    ctx.globalCompositeOperation = 'multiply';
  }
  ctx.fill(path);
  ctx.restore();
}

/** Draw a committed stroke (path is cached per stroke object). */
export function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke) {
  fillStroke(ctx, s, strokePath(s));
}

/** Draw a stroke that is still being drawn (no caching). */
export function drawLiveStroke(ctx: CanvasRenderingContext2D, s: Stroke) {
  fillStroke(ctx, s, new Path2D(outlineToSvg(outline(s, false))));
}

type Bitmap = CanvasImageSource & { width: number; height: number };

export function drawPaper(ctx: CanvasRenderingContext2D, template: Template, background?: Bitmap | null) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0,0,0,0.18)';
  ctx.shadowBlur = 16;
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, PAGE_W, PAGE_H);
  ctx.clip();
  if (background) {
    ctx.drawImage(background, 0, 0, PAGE_W, (PAGE_W * background.height) / background.width);
  }
  ctx.lineWidth = 1;
  if (template === 'lined') {
    ctx.strokeStyle = '#cbd5e1';
    ctx.beginPath();
    for (let y = LINE_GAP * 3; y < PAGE_H; y += LINE_GAP) {
      ctx.moveTo(0, y);
      ctx.lineTo(PAGE_W, y);
    }
    ctx.stroke();
    ctx.strokeStyle = '#fca5a5';
    ctx.beginPath();
    ctx.moveTo(100, 0);
    ctx.lineTo(100, PAGE_H);
    ctx.stroke();
  } else if (template === 'grid') {
    ctx.strokeStyle = '#e2e8f0';
    ctx.beginPath();
    for (let y = LINE_GAP; y < PAGE_H; y += LINE_GAP) {
      ctx.moveTo(0, y);
      ctx.lineTo(PAGE_W, y);
    }
    for (let x = LINE_GAP; x < PAGE_W; x += LINE_GAP) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, PAGE_H);
    }
    ctx.stroke();
  } else if (template === 'dotted') {
    ctx.fillStyle = '#94a3b8';
    for (let y = LINE_GAP; y < PAGE_H; y += LINE_GAP)
      for (let x = LINE_GAP; x < PAGE_W; x += LINE_GAP) ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
  }
  ctx.restore();
}

/** Word-wrap text the same way the on-screen text boxes do (approximately). */
export function drawTextItem(ctx: CanvasRenderingContext2D, it: Item) {
  ctx.save();
  ctx.font = `${TEXT_SIZE}px -apple-system, system-ui, sans-serif`;
  ctx.fillStyle = '#111827';
  ctx.textBaseline = 'top';
  const lh = TEXT_SIZE * TEXT_LINE;
  let y = it.y + (lh - TEXT_SIZE) / 2;
  for (const para of it.data.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > it.w) {
        ctx.fillText(line, it.x, y);
        y += lh;
        line = word;
      } else line = next;
    }
    ctx.fillText(line, it.x, y);
    y += lh;
  }
  ctx.restore();
}

// ---------- Geometry / hit testing ----------

const strokePad = (s: StrokeLike) => (s.tool === 'highlighter' ? s.width * 3 : s.width) + 2;

export function strokeBounds(s: StrokeLike): Rect {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of s.points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const pad = strokePad(s);
  return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
}

export function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Is (x, y) within `r` of the stroke's centre line (plus its thickness)? */
export function hitStroke(s: StrokeLike, x: number, y: number, r: number) {
  const b = strokeBounds(s);
  if (x < b.x - r || y < b.y - r || x > b.x + b.w + r || y > b.y + b.h + r) return false;
  const reach = r + strokePad(s);
  const pts = s.points;
  if (pts.length === 1) return Math.hypot(x - pts[0][0], y - pts[0][1]) <= reach;
  for (let i = 1; i < pts.length; i++) {
    if (distToSegment(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <= reach) return true;
  }
  return false;
}

export function pointInPolygon(x: number, y: number, poly: number[][]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A stroke counts as lassoed when at least half of its points are inside. */
export function strokeInLasso(s: StrokeLike, poly: number[][]) {
  let inside = 0;
  for (const [x, y] of s.points) if (pointInPolygon(x, y, poly)) inside++;
  return inside > 0 && inside >= s.points.length / 2;
}

export function rectCenterInLasso(r: Rect, poly: number[][]) {
  return pointInPolygon(r.x + r.w / 2, r.y + r.h / 2, poly);
}

export function pointInRect(x: number, y: number, r: Rect, pad = 0) {
  return x >= r.x - pad && y >= r.y - pad && x <= r.x + r.w + pad && y <= r.y + r.h + pad;
}

export function unionRect(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function translateStroke(s: Stroke, dx: number, dy: number): Stroke {
  return { ...s, points: s.points.map(([x, y, p]) => [x + dx, y + dy, p]) };
}
