import { getStroke } from 'perfect-freehand';
import type { Item, Page, Point, Stroke, Template } from './db';

/** Fixed page size in page units (portrait, roughly A4/Letter proportion). */
export const PAGE_W = 1024;
export const PAGE_H = 1366;
export const LINE_GAP = 40;
export const TEXT_SIZE = 24;
export const TEXT_LINE = 1.3;

export type Rect = { x: number; y: number; w: number; h: number };

/** Page size in page units (landscape pages are wider; canvas pages grow taller). */
export const pageW = (p: Pick<Page, 'width'>) => p.width ?? PAGE_W;
export const pageH = (p: Pick<Page, 'height' | 'width'>) => p.height ?? (p.width && p.width > PAGE_W ? PAGE_W : PAGE_H);
type StrokeLike = Pick<Stroke, 'tool' | 'width' | 'points' | 'simulate'>;

// ---------- Rendering ----------

type Bitmap = CanvasImageSource & { width: number; height: number };

/**
 * Pencil pressure jitters from sample to sample; fed straight into the width it makes light
 * writing flicker thick-thin (a beaded, dotted look). Ease it a little along the stroke.
 */
export function smoothPressure(points: Point[], k = 0.3): Point[] {
  if (points.length < 3) return points;
  let p = points[0][2] ?? 0.5;
  return points.map((q) => {
    p += ((q[2] ?? 0.5) - p) * k;
    return [q[0], q[1], p];
  });
}

export function outline(s: StrokeLike, last = true) {
  const hl = s.tool === 'highlighter';
  return getStroke(s.simulate ? s.points : smoothPressure(s.points), {
    size: hl ? s.width * 6 : s.width * 2,
    // Thin pens thin less with light pressure, so they never break up into a hairline.
    thinning: hl ? 0 : s.width < 1.3 ? 0.3 : 0.5,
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

export interface PaperOpts {
  w?: number;
  h?: number;
  gap?: number;
}

function hLines(ctx: CanvasRenderingContext2D, x0: number, x1: number, y0: number, y1: number, gap: number) {
  ctx.beginPath();
  for (let y = y0; y < y1; y += gap) {
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
  }
  ctx.stroke();
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size = 18) {
  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 ${size}px -apple-system, system-ui, sans-serif`;
  ctx.textBaseline = 'top';
  ctx.fillText(text, x, y);
}

export function drawPaper(ctx: CanvasRenderingContext2D, template: Template, background?: Bitmap | null, opts: PaperOpts = {}) {
  const W = opts.w ?? PAGE_W;
  const H = opts.h ?? PAGE_H;
  const G = opts.gap ?? LINE_GAP;
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0,0,0,0.18)';
  ctx.shadowBlur = 16;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();
  if (background) {
    ctx.drawImage(background, 0, 0, W, (W * background.height) / background.width);
  }
  ctx.lineWidth = 1;
  const line = '#cbd5e1';
  if (template === 'lined') {
    ctx.strokeStyle = line;
    hLines(ctx, 0, W, G * 3, H, G);
    ctx.strokeStyle = '#fca5a5';
    ctx.beginPath();
    ctx.moveTo(100, 0);
    ctx.lineTo(100, H);
    ctx.stroke();
  } else if (template === 'grid') {
    ctx.strokeStyle = '#e2e8f0';
    hLines(ctx, 0, W, G, H, G);
    ctx.beginPath();
    for (let x = G; x < W; x += G) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
    }
    ctx.stroke();
  } else if (template === 'dotted') {
    ctx.fillStyle = '#94a3b8';
    for (let y = G; y < H; y += G) for (let x = G; x < W; x += G) ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
  } else if (template === 'cornell') {
    // Title band, cue column on the left, summary area at the bottom.
    const top = G * 3;
    const cue = Math.round(W * 0.3);
    const summary = H - Math.round(H * 0.2);
    ctx.strokeStyle = line;
    hLines(ctx, 0, W, top + G, summary, G);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, top);
    ctx.lineTo(W, top);
    ctx.moveTo(cue, top);
    ctx.lineTo(cue, summary);
    ctx.moveTo(0, summary);
    ctx.lineTo(W, summary);
    ctx.stroke();
    label(ctx, 'CUES', 16, top + 10);
    label(ctx, 'NOTES', cue + 16, top + 10);
    label(ctx, 'SUMMARY', 16, summary + 10);
  } else if (template === 'daily') {
    const top = G * 3;
    label(ctx, 'DATE', 24, 24);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, top);
    ctx.lineTo(W, top);
    ctx.stroke();
    // Hour slots on the left, to-do / notes on the right.
    const col = Math.round(W * 0.55);
    const hours = 14;
    const slot = (H - top - G * 2) / hours;
    ctx.lineWidth = 1;
    ctx.strokeStyle = line;
    for (let i = 0; i <= hours; i++) {
      const y = top + G + i * slot;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(col, y);
      ctx.stroke();
      if (i < hours) label(ctx, `${((6 + i - 1) % 12) + 1}${6 + i < 12 ? 'am' : 'pm'}`, 12, y + 8, 15);
    }
    ctx.strokeStyle = '#64748b';
    ctx.beginPath();
    ctx.moveTo(col, top);
    ctx.lineTo(col, H);
    ctx.stroke();
    label(ctx, 'TO DO', col + 20, top + 14);
    ctx.strokeStyle = line;
    for (let y = top + G * 2, n = 0; y < H * 0.55; y += G, n++) {
      ctx.strokeRect(col + 20, y + 10, 18, 18);
      ctx.beginPath();
      ctx.moveTo(col + 48, y + G - 4);
      ctx.lineTo(W - 20, y + G - 4);
      ctx.stroke();
    }
    label(ctx, 'NOTES', col + 20, H * 0.55 + 14);
    hLines(ctx, col, W, H * 0.55 + G * 2, H, G);
  } else if (template === 'weekly') {
    const days = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY', 'NOTES'];
    const top = G * 2;
    const rows = 4;
    const cw = W / 2;
    const rh = (H - top) / rows;
    label(ctx, 'WEEK OF', 24, 22);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let r = 0; r <= rows; r++) {
      ctx.moveTo(0, top + r * rh);
      ctx.lineTo(W, top + r * rh);
    }
    ctx.moveTo(cw, top);
    ctx.lineTo(cw, H);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = line;
    days.forEach((d, i) => {
      const x = (i % 2) * cw;
      const y = top + Math.floor(i / 2) * rh;
      label(ctx, d, x + 16, y + 12, 16);
      hLines(ctx, x + 12, x + cw - 12, y + G * 1.5, y + rh - 4, G);
    });
  } else if (template === 'music') {
    // Groups of five lines (staves).
    ctx.strokeStyle = '#94a3b8';
    const lg = 14;
    const staff = lg * 4;
    const pitch = staff + Math.max(G * 1.5, 60);
    for (let y = 90; y + staff < H - 40; y += pitch) {
      ctx.beginPath();
      for (let k = 0; k < 5; k++) {
        ctx.moveTo(48, y + k * lg);
        ctx.lineTo(W - 48, y + k * lg);
      }
      ctx.moveTo(48, y);
      ctx.lineTo(48, y + staff);
      ctx.moveTo(W - 48, y);
      ctx.lineTo(W - 48, y + staff);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Draws an image item, honouring crop and rotation. */
export function drawImageItem(ctx: CanvasRenderingContext2D, it: Item, bmp: Bitmap, off = { x: 0, y: 0 }) {
  const c = it.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  ctx.save();
  ctx.translate(it.x + off.x + it.w / 2, it.y + off.y + it.h / 2);
  if (it.rot) ctx.rotate(it.rot);
  ctx.drawImage(bmp, c.x * bmp.width, c.y * bmp.height, c.w * bmp.width, c.h * bmp.height, -it.w / 2, -it.h / 2, it.w, it.h);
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

// ---------- Pixel eraser ----------

/** Adds points so no two neighbours are more than `step` apart (so erasing can cut between them). */
export function resample(points: Point[], step: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (i) {
      const q = points[i - 1];
      const n = Math.floor(Math.hypot(p[0] - q[0], p[1] - q[1]) / step);
      for (let k = 1; k < n; k++) {
        const t = k / n;
        out.push([q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t, q[2] + (p[2] - q[2]) * t]);
      }
    }
    out.push(p);
  }
  return out;
}

/**
 * Removes the part of a stroke under a round eraser at (x, y).
 * Returns null when nothing is touched, otherwise the remaining pieces (possibly none).
 */
export function eraseStrokePart(s: Stroke, x: number, y: number, r: number): Point[][] | null {
  const reach = r + strokePad(s) - 2;
  const b = strokeBounds(s);
  if (x < b.x - r || y < b.y - r || x > b.x + b.w + r || y > b.y + b.h + r) return null;
  const pts = resample(s.points, Math.max(1, r / 3));
  const pieces: Point[][] = [];
  let cur: Point[] = [];
  let touched = false;
  for (const p of pts) {
    if (Math.hypot(p[0] - x, p[1] - y) <= reach) {
      touched = true;
      if (cur.length) pieces.push(cur);
      cur = [];
    } else cur.push(p);
  }
  if (cur.length) pieces.push(cur);
  if (!touched) return null;
  // Drop crumbs that would render as dots.
  return pieces.filter((pc) => pc.length > 1 || s.points.length === 1);
}

// ---------- Selection transforms ----------

/** Move by (dx, dy), scale by s and rotate by rot around (cx, cy). */
export interface Xform {
  dx: number;
  dy: number;
  s: number;
  rot: number;
  cx: number;
  cy: number;
}

export const IDENTITY: Xform = { dx: 0, dy: 0, s: 1, rot: 0, cx: 0, cy: 0 };

export function xformPoint(t: Xform, x: number, y: number): [number, number] {
  const c = Math.cos(t.rot);
  const sn = Math.sin(t.rot);
  const px = (x - t.cx) * t.s;
  const py = (y - t.cy) * t.s;
  return [t.cx + px * c - py * sn + t.dx, t.cy + px * sn + py * c + t.dy];
}

export function xformStroke(st: Stroke, t: Xform): Stroke {
  return {
    ...st,
    width: Math.max(0.3, st.width * t.s),
    points: st.points.map(([x, y, p]) => {
      const [nx, ny] = xformPoint(t, x, y);
      return [nx, ny, p];
    }),
  };
}

export function xformItem(it: Item, t: Xform): Item {
  const [cx, cy] = xformPoint(t, it.x + it.w / 2, it.y + it.h / 2);
  const w = it.w * t.s;
  const h = it.type === 'text' ? it.h : it.h * t.s;
  const rot = it.type === 'image' ? (it.rot ?? 0) + t.rot : it.rot;
  return { ...it, x: cx - w / 2, y: cy - h / 2, w, h, ...(rot ? { rot } : {}) };
}

/** Sets the canvas transform for drawing transformed content. */
export function applyXform(ctx: CanvasRenderingContext2D, t: Xform) {
  ctx.translate(t.cx + t.dx, t.cy + t.dy);
  ctx.rotate(t.rot);
  ctx.scale(t.s, t.s);
  ctx.translate(-t.cx, -t.cy);
}
