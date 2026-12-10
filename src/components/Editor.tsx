'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, nextZ, uid, type InkTool, type Item, type Page, type Point, type Stroke } from '@/lib/db';
import { History, PageDoc, emptyChange, type HistoryEntry } from '@/lib/pageDoc';
import {
  IDENTITY,
  PAGE_H,
  PAGE_W,
  LINE_GAP,
  TEXT_FONT,
  applyXform,
  caretAt,
  drawImageItem,
  drawLiveStroke,
  drawPaper,
  drawStroke,
  eraseStrokePart,
  hitStroke,
  newTextBox,
  pageH,
  pageW,
  pointInRect,
  rectCenterInLasso,
  strokeBounds,
  strokeInLasso,
  textHeight,
  textLine,
  textSize,
  unionRect,
  xformItem,
  xformPoint,
  xformStroke,
  type Rect,
  type Xform,
} from '@/lib/ink';
import { recognizeShape } from '@/lib/shapes';
import { addImageAsset, addPage, copyAsset, getPages, startSection } from '@/lib/repo';
import { exportPagePNG } from '@/lib/files';
import { onRemoteChange, useSync } from '@/lib/sync';
import { aiBlocker, convertInk, transcribePage } from '@/lib/ai';
import { TEMPLATES } from '@/lib/templates';
import { sectionOfPage } from '@/lib/sections';
import { useAccent } from '@/lib/accent';
import {
  HL_COLORS,
  HL_WIDTHS,
  PEN_COLORS,
  PEN_WIDTHS,
  getSettings,
  setSettings,
  useSettings,
  type Favorite,
} from '@/lib/settings';
import PageThumb from './PageThumb';
import {
  BackIcon,
  GridIcon,
  CloseIcon,
  CopyIcon,
  CropIcon,
  CutIcon,
  DownloadIcon,
  EraserIcon,
  FitIcon,
  FocusIcon,
  HandIcon,
  HighlighterIcon,
  ImageIcon,
  LassoIcon,
  MoreIcon,
  PenIcon,
  PasteIcon,
  PlusIcon,
  SectionIcon,
  ShapesIcon,
  RedoIcon,
  LockIcon,
  RulerIcon,
  SparkleIcon,
  UnlockIcon,
  TextIcon,
  TrashIcon,
  UndoIcon,
  UnfocusIcon,
} from './icons';

type Tool = 'pen' | 'highlighter' | 'eraser' | 'lasso' | 'text';
type View = { x: number; y: number; s: number };
type Pt = { x: number; y: number };
type Selection = { pageId: string; strokes: Set<string>; items: Set<string> };
type Edge = { o: [number, number]; u: [number, number] };
type Action =
  | {
      kind: 'draw';
      pid: number;
      pageId: string;
      top: number;
      stroke: Stroke;
      /** Where the pen last stopped moving (for "hold to snap to a shape"). */
      hold?: Pt;
      snapped?: boolean;
      /** Ruler edge the stroke follows, in page coordinates. */
      edge?: Edge;
    }
  | { kind: 'erase'; pid: number; removed: Map<string, { doc: PageDoc; stroke: Stroke }>; pieces: Map<string, { doc: PageDoc; orig: Stroke; parts: Stroke[] }> }
  | { kind: 'lasso'; pid: number; pageId: string; top: number; poly: number[][] }
  | { kind: 'xform'; pid: number; mode: 'move' | 'scale' | 'rotate'; start: Pt; center: Pt }
  | { kind: 'crop'; pid: number; edge: 'l' | 'r' | 't' | 'b'; start: Pt; orig: Item }
  | { kind: 'tap'; pid: number; start: Pt; at: Pt; target: 'text' | 'add'; pageId?: string; top: number };
type Gesture = { v: View; a: Pt; d?: number; ruler?: Ruler; ang?: number };
type Ruler = { x: number; y: number; angle: number };
type Clip = { strokes: Stroke[]; items: Item[]; pageId: string };

/** Pages are stacked vertically in one "world" coordinate space. */
const GAP = 40;
const STRIDE = PAGE_H + GAP;
const ADD_TILE_H = 160;
const MARGIN = 24;
/** Room above the first page so the floating toolbar doesn't cover it. */
const TOP = 76;
/** Touches this soon after the Pencil lifts or hovers are treated as a resting palm. */
const PALM_WINDOW_MS = 400;
/**
 * iPadOS sometimes cancels a fast Pencil stroke mid-way (it guesses a system gesture or
 * Scribble). If the Pencil comes back down this soon and this close, carry on the same stroke.
 */
const RESUME_MS = 150;
const RESUME_PX = 60;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 6;
const ERASER_R = 12;
const RULER_L = 1100;
const RULER_W = 110;
const HOLD_MS = 550;
const GAP_SIZES = [{ v: 32, label: 'Narrow' }, { v: 40, label: 'Medium' }, { v: 52, label: 'Wide' }];
/** Shared between notebooks while the app is open. */
let clipboard: Clip | null = null;
const TOOLS: { id: Tool; label: string; key: string; Icon: (p: { size?: number }) => ReactNode }[] = [
  { id: 'pen', label: 'Pen (P)', key: 'p', Icon: PenIcon },
  { id: 'highlighter', label: 'Highlighter (H)', key: 'h', Icon: HighlighterIcon },
  { id: 'eraser', label: 'Eraser (E)', key: 'e', Icon: EraserIcon },
  { id: 'lasso', label: 'Lasso (L)', key: 'l', Icon: LassoIcon },
  { id: 'text', label: 'Text (T)', key: 't', Icon: TextIcon },
];

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const pressureOf = (e: { pointerType: string; pressure: number }) =>
  e.pointerType === 'pen' ? Math.max(0.05, e.pressure || 0.5) : 0.5;
/** On-screen radius of an ink tool, in page units (matches ink.ts outline sizes). */
const inkRadius = (tool: InkTool, width: number) => (tool === 'highlighter' ? width * 3 : width);

export default function Editor({ pageId: startPageId }: { pageId: string }) {
  const settings = useSettings();
  const sync = useSync();
  // Wrapped so "still loading" (undefined) differs from "no such page" ({ page: undefined }).
  const start = useLiveQuery(async () => ({ page: await db.pages.get(startPageId) }), [startPageId]);
  const notebookId = start?.page?.notebookId;
  const notebook = useLiveQuery(() => (notebookId ? db.notebooks.get(notebookId) : undefined), [notebookId]);
  const pages = useLiveQuery(
    async () => (notebookId ? getPages(notebookId) : start ? [] : undefined),
    [notebookId, !!start],
  );

  const [tool, setToolState] = useState<Tool>('pen');
  const [popover, setPopover] = useState<null | 'ink' | 'more' | 'eraser'>(null);
  const [selection, setSelectionState] = useState<Selection | null>(null);
  const [xformState, setXformState] = useState<Xform | null>(null);
  const [cropping, setCroppingState] = useState<string | null>(null);
  const [ruler, setRulerState] = useState(false);
  /** Page lock: fingers and palms can't scroll, zoom or draw; only the Pencil (or mouse) writes. */
  const [locked, setLocked] = useState(false);
  const lockedRef = useRef(false);
  const [hasClip, setHasClip] = useState(!!clipboard);
  const [toast, setToast] = useState('');
  const [editing, setEditingState] = useState<Item | null>(null);
  const [current, setCurrent] = useState(0);
  const [focus, setFocus] = useState(false);
  /** Focus mode drops the side margins so the page fills the screen width. */
  const focusRef = useRef(false);
  focusRef.current = focus;
  const sideMargin = () => (focusRef.current ? 0 : MARGIN);
  const [, setVersion] = useState(0);
  const bump = () => setVersion((v) => v + 1);

  const wrapRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  const liveCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const pagesRef = useRef<Page[]>([]);
  const docs = useRef(new Map<string, PageDoc>());
  const unsubs = useRef(new Map<string, () => void>());
  const loadingDocs = useRef(new Set<string>());
  const history = useRef(new History());
  const bitmaps = useRef(new Map<string, ImageBitmap | null>());
  const viewRef = useRef<View>({ x: 0, y: TOP, s: 1 });
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 });
  const laidOut = useRef(false);
  /** True until the user zooms; while true, resizing re-fits the page to the width. */
  const autoFit = useRef(true);
  const pendingScroll = useRef<number | null>(null);
  const pointers = useRef(new Map<number, Pt & { type: string }>());
  const gestureRef = useRef<Gesture | null>(null);
  const panTrack = useRef({ t: 0, vx: 0, vy: 0, last: { x: 0, y: 0 } });
  const inertia = useRef(0);
  const actionRef = useRef<Action | null>(null);
  const penDown = useRef(false);
  /** Palm rejection: when the Pencil last lifted or hovered, and the view before the first finger landed. */
  const penSeen = useRef(0);
  /** A Pencil stroke iPadOS cancelled, kept briefly in case the Pencil continues it. */
  const cancelled = useRef<{ a: Action & { kind: 'draw' }; t: number; at: Pt; timer: ReturnType<typeof setTimeout> } | null>(null);
  /** Pencil event counts, shown with ?inkdebug=1 to diagnose broken strokes on a device. */
  const inkStats = useRef({ down: 0, up: 0, cancel: 0, resumed: 0, moves: 0, coalesced: 0, strokes: 0, lastPts: 0 });
  const [inkDebug, setInkDebug] = useState<string | null>(null);
  const viewBeforeTouch = useRef<View | null>(null);
  const hidden = useRef(new Set<string>());
  const hoverRef = useRef<Pt | null>(null);
  const selRef = useRef<Selection | null>(null);
  /** Live transform of the selection while moving / scaling / rotating it. */
  const xformRef = useRef<Xform | null>(null);
  const cropRef = useRef<string | null>(null);
  /** Item being cropped, with its in-progress geometry. */
  const cropPreview = useRef<Item | null>(null);
  const rulerRef = useRef<Ruler | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Pieces of strokes cut by the pixel eraser, drawn until the swipe ends. */
  const tempStrokes = useRef(new Map<string, Stroke[]>());
  const layout = useRef({ tops: [] as number[], total: 0, maxW: PAGE_W });
  const isCanvas = useRef(false);
  const cache = useRef(new Map<string, { c: HTMLCanvasElement; sig: string; scale: number; stale: boolean }>());
  const bitmapGen = useRef(0);
  const reRender = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const editingRef = useRef<Item | null>(null);
  const currentRef = useRef(0);
  const toolRef = useRef<Tool>('pen');
  const raf = useRef({ id: 0, base: false });
  toolRef.current = tool;

  // ---------- page geometry ----------

  const computeLayout = (list: Page[]) => {
    const tops: number[] = [];
    let y = 0;
    let maxW = PAGE_W;
    for (const p of list) {
      tops.push(y);
      y += pageH(p) + GAP;
      maxW = Math.max(maxW, pageW(p));
    }
    layout.current = { tops, total: y, maxW };
  };

  /** Index of the page whose slot contains world y (clamped to the list). */
  const indexAtY = (y: number) => {
    const { tops } = layout.current;
    let lo = 0;
    let hi = tops.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (tops[m] <= y) lo = m;
      else hi = m - 1;
    }
    return lo;
  };

  const topOf = (pageId: string) => {
    const i = pagesRef.current.findIndex((p) => p.id === pageId);
    return i < 0 ? 0 : layout.current.tops[i];
  };

  const toWorld = (p: Pt): Pt => {
    const v = viewRef.current;
    return { x: (p.x - v.x) / v.s, y: (p.y - v.y) / v.s };
  };

  const pageAtWorld = (w: Pt) => {
    const list = pagesRef.current;
    if (!list.length || w.y < 0) return null;
    const i = indexAtY(w.y);
    const top = layout.current.tops[i];
    if (w.y - top > pageH(list[i])) return null; // in the gap between pages
    return { page: list[i], index: i, top, local: { x: w.x, y: w.y - top } };
  };

  const addTileShown = () => !isCanvas.current;

  const inAddTile = (w: Pt) => {
    const top = layout.current.total;
    return addTileShown() && w.y >= top && w.y <= top + ADD_TILE_H && w.x >= 0 && w.x <= PAGE_W;
  };

  const visibleRange = () => {
    const n = pagesRef.current.length;
    const v = viewRef.current;
    const y0 = -v.y / v.s;
    const y1 = (sizeRef.current.h - v.y) / v.s;
    return { first: clamp(indexAtY(y0), 0, n - 1), last: clamp(indexAtY(y1), 0, n - 1) };
  };

  const clampView = (v: View): View => {
    const { w, h } = sizeRef.current;
    const contentH = (layout.current.total + (addTileShown() ? ADD_TILE_H : 0)) * v.s;
    const pw = layout.current.maxW * v.s;
    const x = pw <= w ? (w - pw) / 2 : clamp(v.x, w - pw - sideMargin(), sideMargin());
    const y = clamp(v.y, Math.min(TOP, h - contentH - MARGIN), TOP);
    return { s: v.s, x, y };
  };

  const setView = (v: View) => {
    viewRef.current = clampView(v);
    scheduleDraw(true);
  };

  const scrollToPage = (i: number) => {
    const v = viewRef.current;
    setView({ ...v, y: TOP - (layout.current.tops[i] ?? 0) * v.s });
  };

  /** Scale so the page fills the width. Keeps the scroll position unless jumping to the current page. */
  const fitWidth = (keepScroll = false) => {
    autoFit.current = true;
    const { w } = sizeRef.current;
    const v = viewRef.current;
    const s = clamp((w - sideMargin() * 2) / layout.current.maxW, MIN_ZOOM, 2);
    const y = keepScroll ? (v.y / v.s) * s : TOP - (layout.current.tops[currentRef.current] ?? 0) * s;
    setView({ s, x: 0, y });
  };

  // ---------- data loading ----------

  const loadAsset = (id?: string) => {
    if (!id || bitmaps.current.has(id)) return;
    bitmaps.current.set(id, null);
    db.assets.get(id).then(async (a) => {
      // Bytes not downloaded yet (synced from another device): try again later.
      if (!a?.blob) {
        bitmaps.current.delete(id);
        return;
      }
      bitmaps.current.set(id, await createImageBitmap(a.blob));
      bitmapGen.current++;
      scheduleDraw(true);
    });
  };

  const attachDoc = (d: PageDoc) => {
    docs.current.set(d.pageId, d);
    const onChange = () => {
      d.items.forEach((it) => it.type === 'image' && loadAsset(it.data));
      bump();
      scheduleDraw(true);
    };
    unsubs.current.set(d.pageId, d.subscribe(onChange));
    onChange();
  };

  const ensureDoc = async (pageId: string) => {
    const have = docs.current.get(pageId);
    if (have) return have;
    const d = await PageDoc.load(pageId);
    if (!docs.current.has(pageId)) attachDoc(d);
    return docs.current.get(pageId)!;
  };

  const ensureVisibleDocs = () => {
    const list = pagesRef.current;
    if (!list.length) return;
    const { first, last } = visibleRange();
    for (let i = Math.max(0, first - 1); i <= Math.min(list.length - 1, last + 1); i++) {
      const id = list[i].id;
      if (docs.current.has(id) || loadingDocs.current.has(id)) continue;
      loadingDocs.current.add(id);
      ensureDoc(id).finally(() => loadingDocs.current.delete(id));
    }
  };

  // ---------- drawing ----------

  const selectionRect = (sel: Selection | null): Rect | null => {
    const d = sel && docs.current.get(sel.pageId);
    if (!sel || !d) return null;
    return unionRect([
      ...d.strokes.filter((s) => sel.strokes.has(s.id)).map(strokeBounds),
      ...d.items.filter((i) => sel.items.has(i.id)),
    ]);
  };

  /** Corners of the selection box (with its live transform), in page coordinates. */
  const selectionBox = (sel: Selection | null) => {
    const r = selectionRect(sel);
    if (!r) return null;
    const t = xformRef.current ?? IDENTITY;
    const pad = 10;
    const corners = [
      [r.x - pad, r.y - pad],
      [r.x + r.w + pad, r.y - pad],
      [r.x + r.w + pad, r.y + r.h + pad],
      [r.x - pad, r.y + r.h + pad],
    ].map(([x, y]) => xformPoint(t, x, y));
    const top = xformPoint(t, r.x + r.w / 2, r.y - pad);
    const ang = t.rot;
    const rotHandle: [number, number] = [top[0] + Math.sin(ang) * 44 * t.s, top[1] - Math.cos(ang) * 44 * t.s];
    return { r, corners, rotHandle, center: { x: r.x + r.w / 2, y: r.y + r.h / 2 } };
  };

  const applyView = (ctx: CanvasRenderingContext2D) => {
    const { dpr } = sizeRef.current;
    const v = viewRef.current;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.setTransform(dpr * v.s, 0, 0, dpr * v.s, dpr * v.x, dpr * v.y);
  };

  const drawAddTile = (ctx: CanvasRenderingContext2D, top: number) => {
    ctx.save();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.roundRect(0, top, PAGE_W, ADD_TILE_H, 16);
    ctx.stroke();
    ctx.fillStyle = '#64748b';
    ctx.font = '500 32px -apple-system, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('+  Add page', PAGE_W / 2, top + ADD_TILE_H / 2);
    ctx.restore();
  };

  /** Paints a page's paper, images and ink (no live selection effects). */
  const paintPage = (ctx: CanvasRenderingContext2D, p: Page, d: PageDoc | undefined, shadow: boolean) => {
    const bg = p.backgroundId ? bitmaps.current.get(p.backgroundId) : null;
    if (!shadow) {
      // The cached copy is clipped to the page anyway; skip the shadow work.
      ctx.save();
      ctx.shadowColor = 'transparent';
    }
    drawPaper(ctx, p.template, bg, { w: pageW(p), h: pageH(p), gap: p.lineGap });
    if (!shadow) ctx.restore();
    if (!d) return;
    for (const it of d.items) {
      const bmp = it.type === 'image' ? bitmaps.current.get(it.data) : null;
      if (bmp) drawImageItem(ctx, it, bmp);
    }
    for (const st of d.strokes) drawStroke(ctx, st);
  };

  /** Pages are cached as bitmaps at the current zoom so panning doesn't redraw thousands of strokes. */
  const cachedPage = (p: Page, d: PageDoc) => {
    const { dpr } = sizeRef.current;
    // Exactly the screen's scale, so the bitmap is copied pixel for pixel: resampling a
    // cached page smears thin ink into uneven, dotted-looking lines.
    const scale = viewRef.current.s * dpr;
    const w = Math.ceil(pageW(p) * scale);
    const h = Math.ceil(pageH(p) * scale);
    if (w * h > 24_000_000 || w > 8192 || h > 8192) return null; // too big at this zoom: draw directly
    const sig = `${d.version}|${p.template}|${p.lineGap}|${p.width}|${p.height}|${p.backgroundId}|${bitmapGen.current}`;
    const have = cache.current.get(p.id);
    if (have && have.sig === sig) {
      if (have.scale === scale) return have;
      // While the zoom is changing, reuse the old bitmap (stretched) and re-render once it settles.
      if (!have.stale) {
        clearTimeout(reRender.current);
        reRender.current = setTimeout(() => {
          cache.current.forEach((c) => (c.stale = true));
          scheduleDraw(true);
        }, 180);
        return have;
      }
    }
    const c = have?.c ?? document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    paintPage(ctx, p, d, false);
    const entry = { c, sig, scale, stale: false };
    cache.current.set(p.id, entry);
    return entry;
  };

  const drawBase = () => {
    const ctx = baseRef.current?.getContext('2d');
    if (!ctx) return;
    applyView(ctx);
    const v = viewRef.current;
    const list = pagesRef.current;
    const { tops, total } = layout.current;
    const sel = selRef.current;
    const t = xformRef.current;
    const cropId = cropPreview.current?.id;
    const { first, last } = list.length ? visibleRange() : { first: 0, last: -1 };
    for (let i = first; i <= last; i++) {
      const p = list[i];
      const d = docs.current.get(p.id);
      const temp = tempStrokes.current.get(p.id);
      const moving = t && sel?.pageId === p.id ? sel : null;
      const special = moving || temp || (cropId && sel?.pageId === p.id) || (hidden.current.size && d?.strokes.some((s) => hidden.current.has(s.id)));
      ctx.save();
      ctx.translate(0, tops[i]);
      const cached = !special && d ? cachedPage(p, d) : null;
      if (cached) {
        ctx.save();
        ctx.fillStyle = '#fff';
        ctx.shadowColor = 'rgba(0,0,0,0.18)';
        ctx.shadowBlur = 16 * v.s;
        ctx.fillRect(0, 0, pageW(p), pageH(p));
        ctx.restore();
        if (cached.scale === v.s * sizeRef.current.dpr) {
          // Same scale as the screen: copy it 1:1 onto whole device pixels, so thin ink stays crisp.
          const { dpr } = sizeRef.current;
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.drawImage(cached.c, Math.round(dpr * v.x), Math.round(dpr * (v.y + tops[i] * v.s)));
          ctx.restore();
        } else ctx.drawImage(cached.c, 0, 0, pageW(p), pageH(p));
      } else if (!special || !d) {
        paintPage(ctx, p, d, true);
      } else {
        drawPaper(ctx, p.template, p.backgroundId ? bitmaps.current.get(p.backgroundId) : null, { w: pageW(p), h: pageH(p), gap: p.lineGap });
        for (const it0 of d.items) {
          const it = it0.id === cropId ? cropPreview.current! : moving?.items.has(it0.id) ? xformItem(it0, t!) : it0;
          const bmp = it.type === 'image' ? bitmaps.current.get(it.data) : null;
          if (bmp) drawImageItem(ctx, it, bmp);
        }
        const strokes = temp ? [...d.strokes, ...temp].sort((a, b) => a.z - b.z) : d.strokes;
        for (const st of strokes) {
          if (hidden.current.has(st.id)) continue;
          if (moving?.strokes.has(st.id)) {
            ctx.save();
            applyXform(ctx, t!);
            drawStroke(ctx, st);
            ctx.restore();
          } else drawStroke(ctx, st);
        }
      }
      ctx.restore();
    }
    if (list.length && last === list.length - 1 && addTileShown()) drawAddTile(ctx, total);
    // Forget cached bitmaps of pages far off screen.
    for (const id of cache.current.keys()) {
      const i = list.findIndex((p) => p.id === id);
      if (i < first - 2 || i > last + 2) cache.current.delete(id);
    }
    if (overlayRef.current) overlayRef.current.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.s})`;
    if (!list.length) return;

    ensureVisibleDocs();
    const centre = (sizeRef.current.h / 2 - v.y) / v.s;
    const cur = clamp(indexAtY(centre), 0, list.length - 1);
    if (cur !== currentRef.current) {
      currentRef.current = cur;
      setCurrent(cur);
      window.history.replaceState(null, '', `/editor?id=${list[cur].id}`);
    }
  };

  const rulerCorners = (r: Ruler) => {
    const c = Math.cos(r.angle);
    const sn = Math.sin(r.angle);
    return [
      [-RULER_L / 2, -RULER_W / 2],
      [RULER_L / 2, -RULER_W / 2],
      [RULER_L / 2, RULER_W / 2],
      [-RULER_L / 2, RULER_W / 2],
    ].map(([x, y]) => [r.x + x * c - y * sn, r.y + x * sn + y * c]);
  };

  /** Is world point w on the ruler? */
  const onRuler = (w: Pt) => {
    const r = rulerRef.current;
    if (!r) return false;
    const dx = w.x - r.x;
    const dy = w.y - r.y;
    const along = dx * Math.cos(r.angle) + dy * Math.sin(r.angle);
    const across = -dx * Math.sin(r.angle) + dy * Math.cos(r.angle);
    return Math.abs(along) <= RULER_L / 2 && Math.abs(across) <= RULER_W / 2;
  };

  /** The ruler edge a pen stroke starting at world point w should follow, if close enough. */
  const rulerEdgeAt = (w: Pt, top: number): Edge | undefined => {
    const r = rulerRef.current;
    if (!r) return;
    const u: [number, number] = [Math.cos(r.angle), Math.sin(r.angle)];
    const n: [number, number] = [-u[1], u[0]];
    const dx = w.x - r.x;
    const dy = w.y - r.y;
    const along = dx * u[0] + dy * u[1];
    const across = dx * n[0] + dy * n[1];
    if (Math.abs(along) > RULER_L / 2 + 40) return;
    for (const side of [-1, 1]) {
      if (Math.abs(across - side * (RULER_W / 2)) < 26) {
        const o: [number, number] = [r.x + n[0] * side * (RULER_W / 2 + 2), r.y + n[1] * side * (RULER_W / 2 + 2) - top];
        return { o, u };
      }
    }
  };

  const drawRuler = (ctx: CanvasRenderingContext2D, r: Ruler, s: number) => {
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.rotate(r.angle);
    ctx.fillStyle = 'rgba(100,116,139,0.28)';
    ctx.strokeStyle = 'rgba(51,65,85,0.7)';
    ctx.lineWidth = 1.5 / s;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.roundRect(-RULER_L / 2, -RULER_W / 2, RULER_L, RULER_W, 8);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    for (let x = -RULER_L / 2 + 20, k = 1; x < RULER_L / 2; x += 20, k++) {
      const len = k % 5 === 0 ? 22 : 11;
      ctx.moveTo(x, -RULER_W / 2);
      ctx.lineTo(x, -RULER_W / 2 + len);
      ctx.moveTo(x, RULER_W / 2);
      ctx.lineTo(x, RULER_W / 2 - len);
    }
    ctx.stroke();
    const deg = Math.round((((-r.angle * 180) / Math.PI) % 360 + 360) % 360);
    ctx.fillStyle = 'rgba(30,41,59,0.85)';
    ctx.font = `600 ${Math.max(18, 14 / s)}px -apple-system, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${deg}°`, 0, 0);
    ctx.restore();
  };

  const drawLive = () => {
    const canvas = liveRef.current;
    if (!canvas) return;
    const ctx = (liveCtxRef.current ??= canvas.getContext('2d', { desynchronized: true }));
    if (!ctx) return;
    applyView(ctx);
    const s = viewRef.current.s;
    const a = actionRef.current;
    if (rulerRef.current) drawRuler(ctx, rulerRef.current, s);
    // A stroke iPadOS cancelled stays on screen while we wait to see if the Pencil continues it.
    for (const d of [a, cancelled.current?.a]) {
      if (d?.kind !== 'draw') continue;
      ctx.save();
      ctx.translate(0, d.top);
      drawLiveStroke(ctx, d.stroke);
      ctx.restore();
    }
    ctx.lineWidth = 1.5 / s;
    ctx.setLineDash([6 / s, 4 / s]);
    ctx.strokeStyle = '#3b82f6';
    if (a?.kind === 'lasso' && a.poly.length > 1) {
      ctx.beginPath();
      a.poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y + a.top) : ctx.moveTo(x, y + a.top)));
      ctx.stroke();
    }
    const sel = selRef.current;
    const crop = cropRef.current;
    const box = !crop ? selectionBox(sel) : null;
    if (sel && box) {
      const top = topOf(sel.pageId);
      ctx.save();
      ctx.translate(0, top);
      ctx.fillStyle = 'rgba(59,130,246,0.06)';
      ctx.beginPath();
      box.corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Handles: resize (bottom-right) and rotate (above the top edge).
      ctx.setLineDash([]);
      const [bx, by] = box.corners[2];
      const [tx, ty] = xformPoint(xformRef.current ?? IDENTITY, box.r.x + box.r.w / 2, box.r.y - 10);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(box.rotHandle[0], box.rotHandle[1]);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.lineWidth = 2 / s;
      for (const [hx, hy] of [[bx, by], box.rotHandle]) {
        ctx.beginPath();
        ctx.arc(hx, hy, 9 / s, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
    if (sel && crop) {
      const d = docs.current.get(sel.pageId);
      const it = cropPreview.current ?? d?.items.find((i) => i.id === crop);
      if (it) {
        const top = topOf(sel.pageId);
        ctx.save();
        ctx.translate(0, top);
        ctx.setLineDash([]);
        ctx.strokeStyle = '#3b82f6';
        ctx.lineWidth = 2 / s;
        ctx.strokeRect(it.x, it.y, it.w, it.h);
        ctx.fillStyle = '#3b82f6';
        const L = Math.min(60, it.w / 3, it.h / 3);
        const T = 7 / s;
        ctx.fillRect(it.x - T / 2, it.y + it.h / 2 - L / 2, T, L);
        ctx.fillRect(it.x + it.w - T / 2, it.y + it.h / 2 - L / 2, T, L);
        ctx.fillRect(it.x + it.w / 2 - L / 2, it.y - T / 2, L, T);
        ctx.fillRect(it.x + it.w / 2 - L / 2, it.y + it.h - T / 2, L, T);
        ctx.restore();
      }
    }
    // Hover cursor (Apple Pencil hover on supported iPads, or a mouse).
    const hp = hoverRef.current;
    const t = toolRef.current;
    if (hp && !a) {
      ctx.setLineDash([]);
      ctx.beginPath();
      if (t === 'pen' || t === 'highlighter') {
        const ink = getSettings()[t];
        ctx.arc(hp.x, hp.y, Math.max(inkRadius(t, ink.width), 1.5 / s), 0, Math.PI * 2);
        ctx.fillStyle = ink.color;
        ctx.globalAlpha = 0.5;
        ctx.fill();
        ctx.globalAlpha = 1;
      } else if (t === 'eraser') {
        ctx.arc(hp.x, hp.y, ERASER_R, 0, Math.PI * 2);
        ctx.strokeStyle = '#64748b';
        ctx.stroke();
      }
    }
  };

  const scheduleDraw = (base = true) => {
    raf.current.base ||= base;
    if (raf.current.id) return;
    raf.current.id = requestAnimationFrame(() => {
      const needBase = raf.current.base;
      raf.current = { id: 0, base: false };
      if (needBase) drawBase();
      drawLive();
    });
  };

  // ---------- state helpers ----------

  const setSelection = (sel: Selection | null) => {
    selRef.current = sel;
    setSelectionState(sel);
    setCropping(null);
    scheduleDraw(true);
  };

  const setCropping = (id: string | null) => {
    cropRef.current = id;
    cropPreview.current = null;
    setCroppingState(id);
    scheduleDraw(true);
  };

  const setXform = (t: Xform | null) => {
    xformRef.current = t;
    // Text boxes are HTML; only re-render React when they are part of the selection.
    if (selRef.current?.items.size || !t) setXformState(t);
  };

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((m) => (m === msg ? '' : m)), 3500);
  };

  const setEditing = (it: Item | null) => {
    editingRef.current = it;
    setEditingState(it);
  };

  const applyHistory = (entry: HistoryEntry) => {
    history.current.apply(entry);
    bump();
  };

  const commitEditing = () => {
    const ed = editingRef.current;
    if (!ed) return;
    setEditing(null);
    const d = docs.current.get(ed.pageId);
    if (!d) return;
    const orig = d.items.find((i) => i.id === ed.id);
    const text = ed.data.replace(/\s+$/, '');
    const next = { ...ed, data: text, h: textHeight({ ...ed, data: text }) };
    const change = emptyChange();
    if (!orig) {
      if (text) change.itemsAfter = [next];
    } else if (!text) {
      change.itemsBefore = [orig];
    } else if (text !== orig.data || next.h !== orig.h) {
      change.itemsBefore = [orig];
      change.itemsAfter = [next];
    }
    applyHistory([{ doc: d, change }]);
  };

  const setTool = (t: Tool) => {
    commitEditing();
    if (t !== 'lasso') setSelection(null);
    setToolState(t);
    scheduleDraw(false);
  };

  const onToolButton = (t: Tool) => {
    if (t === tool && (t === 'pen' || t === 'highlighter')) setPopover((p) => (p === 'ink' ? null : 'ink'));
    else if (t === tool && t === 'eraser') setPopover((p) => (p === 'eraser' ? null : 'eraser'));
    else {
      setPopover(null);
      setTool(t);
    }
  };

  const applyFavorite = (f: Favorite) => {
    setSettings({ [f.tool]: { color: f.color, width: f.width } });
    setTool(f.tool);
  };

  // ---------- effects ----------

  const tryInitialLayout = () => {
    const list = pagesRef.current;
    if (laidOut.current || !list.length || sizeRef.current.w <= 0) return;
    laidOut.current = true;
    const i = Math.max(0, list.findIndex((p) => p.id === startPageId));
    currentRef.current = i;
    setCurrent(i);
    fitWidth();
  };

  useEffect(() => {
    if (!pages) return;
    pagesRef.current = pages;
    computeLayout(pages);
    const ids = new Set(pages.map((p) => p.id));
    for (const id of [...docs.current.keys()]) {
      if (ids.has(id)) continue;
      unsubs.current.get(id)?.();
      unsubs.current.delete(id);
      docs.current.delete(id);
    }
    pages.forEach((p) => loadAsset(p.backgroundId));
    tryInitialLayout();
    if (pendingScroll.current !== null && pendingScroll.current < pages.length) {
      scrollToPage(pendingScroll.current);
      pendingScroll.current = null;
    }
    scheduleDraw(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages]);

  useEffect(() => {
    isCanvas.current = notebook?.kind === 'canvas';
    scheduleDraw(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notebook?.kind]);

  // ?inkdebug=1 shows live Pencil event counts (for diagnosing broken strokes on a device).
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('inkdebug')) return;
    const id = setInterval(() => {
      const st = inkStats.current;
      setInkDebug(
        `down ${st.down} · up ${st.up} · cancel ${st.cancel} · resumed ${st.resumed} · strokes ${st.strokes} · last ${st.lastPts} pts · ` +
          `moves ${st.moves} · coalesced ${st.coalesced}${'getCoalescedEvents' in PointerEvent.prototype ? '' : ' (unsupported)'}`,
      );
    }, 400);
    return () => clearInterval(id);
  }, []);

  // Entering or leaving focus mode changes the side margins: refit unless the user zoomed.
  useEffect(() => {
    if (!laidOut.current) return;
    if (autoFit.current) fitWidth(true);
    else setView(viewRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  useEffect(() => {
    const subs = unsubs.current;
    // Another device changed pages we have open: re-read them.
    const offRemote = onRemoteChange((ids) => {
      ids.forEach((id) => {
        if (actionRef.current && 'pageId' in actionRef.current && actionRef.current.pageId === id) return;
        docs.current.get(id)?.reload();
      });
    });
    const onAssets = () => {
      for (const [id, b] of [...bitmaps.current]) if (!b) bitmaps.current.delete(id);
      pagesRef.current.forEach((p) => loadAsset(p.backgroundId));
      docs.current.forEach((d) => d.items.forEach((it) => it.type === 'image' && loadAsset(it.data)));
    };
    window.addEventListener('inotes-assets', onAssets);
    return () => {
      subs.forEach((u) => u());
      offRemote();
      window.removeEventListener('inotes-assets', onAssets);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The canvas only exists once the notebook's pages are known (see the early returns below).
  const shellReady = pages !== undefined;
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = liveRef.current;
    if (!wrap || !canvas) return;
    const ro = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1;
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      sizeRef.current = { w, h, dpr };
      for (const c of [baseRef.current, liveRef.current]) {
        if (!c) continue;
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
        c.style.width = `${w}px`;
        c.style.height = `${h}px`;
      }
      if (!laidOut.current) tryInitialLayout();
      else if (autoFit.current) fitWidth(true);
      else setView(viewRef.current);
      scheduleDraw(true);
    });
    ro.observe(wrap);

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      stopInertia();
      const v = viewRef.current;
      if (e.ctrlKey || e.metaKey) {
        autoFit.current = false;
        const p = local(e);
        const s = clamp(v.s * Math.exp(-e.deltaY * 0.01), MIN_ZOOM, MAX_ZOOM);
        const px = (p.x - v.x) / v.s;
        const py = (p.y - v.y) / v.s;
        setView({ s, x: p.x - px * s, y: p.y - py * s });
      } else setView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    // Stop iOS from turning a long press / double tap into selection, callouts or zoom.
    const prevent = (e: Event) => e.preventDefault();
    // Also stop it on move: otherwise iPadOS can claim a fast Pencil stroke as a
    // scroll, Scribble or system gesture and cancel it half-way (a broken line).
    canvas.addEventListener('touchstart', prevent, { passive: false });
    canvas.addEventListener('touchmove', prevent, { passive: false });
    canvas.addEventListener('gesturestart', prevent);
    return () => {
      ro.disconnect();
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('touchstart', prevent);
      canvas.removeEventListener('touchmove', prevent);
      canvas.removeEventListener('gesturestart', prevent);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shellReady]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editingRef.current || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && selRef.current) {
        deleteSelection();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c' && selRef.current) {
        e.preventDefault();
        copySelection();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'x' && selRef.current) {
        e.preventDefault();
        cutSelection();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v' && clipboard) {
        e.preventDefault();
        paste();
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const t = TOOLS.find((x) => x.key === e.key.toLowerCase());
        if (t) setTool(t.id);
        if (e.key === 'Escape') {
          setSelection(null);
          setPopover(null);
          setFocus(false);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- pointer handling ----------

  function local(e: { clientX: number; clientY: number }): Pt {
    const r = liveRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  const touches = () => [...pointers.current.values()].filter((p) => p.type === 'touch');

  const stopInertia = () => {
    if (inertia.current) cancelAnimationFrame(inertia.current);
    inertia.current = 0;
  };

  const startInertia = (vx: number, vy: number) => {
    let last = performance.now();
    const step = (t: number) => {
      const dt = Math.min(32, t - last);
      last = t;
      const decay = Math.pow(0.95, dt / 16);
      vx *= decay;
      vy *= decay;
      const v = viewRef.current;
      setView({ ...v, x: v.x + vx * dt, y: v.y + vy * dt });
      inertia.current = Math.hypot(vx, vy) > 0.02 ? requestAnimationFrame(step) : 0;
    };
    inertia.current = requestAnimationFrame(step);
  };

  const startGesture = () => {
    const t = touches();
    const v = { ...viewRef.current };
    if (!t.length) {
      gestureRef.current = null;
      return;
    }
    // Fingers that start on the ruler move / rotate the ruler instead of the page.
    const prev = gestureRef.current;
    const ruler = rulerRef.current && (prev?.ruler || onRuler(toWorld(t[0]))) ? { ...rulerRef.current } : undefined;
    if (t.length === 1) {
      gestureRef.current = { v, a: { x: t[0].x, y: t[0].y }, ruler };
      panTrack.current = { t: performance.now(), vx: 0, vy: 0, last: { x: t[0].x, y: t[0].y } };
    } else {
      gestureRef.current = { v, a: mid(t[0], t[1]), d: dist(t[0], t[1]), ruler, ang: Math.atan2(t[1].y - t[0].y, t[1].x - t[0].x) };
    }
  };

  const moveGesture = () => {
    const g = gestureRef.current;
    const t = touches();
    if (!g || !t.length) return;
    if (g.ruler) {
      const s = viewRef.current.s;
      const anchor = g.d === undefined || t.length < 2 ? t[0] : mid(t[0], t[1]);
      let angle = g.ruler.angle;
      if (g.ang !== undefined && t.length >= 2) {
        angle += Math.atan2(t[1].y - t[0].y, t[1].x - t[0].x) - g.ang;
        // Snap to multiples of 45° when close.
        const step = Math.PI / 4;
        const near = Math.round(angle / step) * step;
        if (Math.abs(angle - near) < 0.035) angle = near;
      }
      rulerRef.current = { x: g.ruler.x + (anchor.x - g.a.x) / s, y: g.ruler.y + (anchor.y - g.a.y) / s, angle };
      scheduleDraw(false);
      return;
    }
    if (g.d === undefined || t.length < 2) {
      const now = performance.now();
      const tr = panTrack.current;
      const dt = now - tr.t;
      if (dt > 0) {
        tr.vx = 0.8 * ((t[0].x - tr.last.x) / dt) + 0.2 * tr.vx;
        tr.vy = 0.8 * ((t[0].y - tr.last.y) / dt) + 0.2 * tr.vy;
        tr.t = now;
        tr.last = { x: t[0].x, y: t[0].y };
      }
      setView({ s: g.v.s, x: g.v.x + t[0].x - g.a.x, y: g.v.y + t[0].y - g.a.y });
    } else {
      autoFit.current = false;
      const m = mid(t[0], t[1]);
      const s = clamp((g.v.s * dist(t[0], t[1])) / g.d, MIN_ZOOM, MAX_ZOOM);
      const px = (g.a.x - g.v.x) / g.v.s;
      const py = (g.a.y - g.v.y) / g.v.s;
      setView({ s, x: m.x - px * s, y: m.y - py * s });
    }
  };

  const cancelAction = () => {
    const a = actionRef.current;
    actionRef.current = null;
    clearTimeout(holdTimer.current);
    hidden.current.clear();
    tempStrokes.current.clear();
    if (a?.kind === 'xform') setXform(null);
    if (a?.kind === 'crop') cropPreview.current = null;
    scheduleDraw(true);
  };

  const eraseAt = (a: Extract<Action, { kind: 'erase' }>, w: Pt) => {
    const hit = pageAtWorld(w);
    const d = hit && docs.current.get(hit.page.id);
    if (!hit || !d) return;
    const { x, y } = hit.local;
    let changed = false;
    if (getSettings().eraserMode === 'pixel') {
      for (const st of d.strokes) {
        if (a.pieces.has(st.id) || hidden.current.has(st.id)) continue;
        const parts = eraseStrokePart(st, x, y, ERASER_R);
        if (!parts) continue;
        a.pieces.set(st.id, { doc: d, orig: st, parts: parts.map((points) => ({ ...st, id: uid(), points })) });
        hidden.current.add(st.id);
        changed = true;
      }
      for (const entry of a.pieces.values()) {
        if (entry.doc !== d) continue;
        const next: Stroke[] = [];
        for (const part of entry.parts) {
          const cut = eraseStrokePart(part, x, y, ERASER_R);
          if (!cut) next.push(part);
          else {
            changed = true;
            next.push(...cut.map((points) => ({ ...part, id: uid(), points })));
          }
        }
        entry.parts = next;
      }
      if (changed) {
        tempStrokes.current.set(
          hit.page.id,
          [...a.pieces.values()].filter((e) => e.doc === d).flatMap((e) => e.parts),
        );
      }
    } else {
      for (const st of d.strokes) {
        if (a.removed.has(st.id) || !hitStroke(st, x, y, ERASER_R)) continue;
        a.removed.set(st.id, { doc: d, stroke: st });
        hidden.current.add(st.id);
        changed = true;
      }
    }
    if (changed) scheduleDraw(true);
  };

  /** Which selection handle (if any) is under page point lp. */
  const handleAt = (pageId: string, lp: Pt): 'scale' | 'rotate' | 'move' | null => {
    const sel = selRef.current;
    if (!sel || sel.pageId !== pageId || cropRef.current) return null;
    const box = selectionBox(sel);
    if (!box) return null;
    const reach = 22 / viewRef.current.s;
    const [bx, by] = box.corners[2];
    if (Math.hypot(lp.x - bx, lp.y - by) < reach) return 'scale';
    if (Math.hypot(lp.x - box.rotHandle[0], lp.y - box.rotHandle[1]) < reach) return 'rotate';
    if (pointInRect(lp.x, lp.y, box.r, 12)) return 'move';
    return null;
  };

  const cropEdgeAt = (pageId: string, lp: Pt): 'l' | 'r' | 't' | 'b' | null => {
    const sel = selRef.current;
    const id = cropRef.current;
    const it = id && sel?.pageId === pageId ? docs.current.get(pageId)?.items.find((i) => i.id === id) : null;
    if (!it) return null;
    const reach = 26 / viewRef.current.s;
    const inY = lp.y > it.y - reach && lp.y < it.y + it.h + reach;
    const inX = lp.x > it.x - reach && lp.x < it.x + it.w + reach;
    if (inY && Math.abs(lp.x - it.x) < reach) return 'l';
    if (inY && Math.abs(lp.x - (it.x + it.w)) < reach) return 'r';
    if (inX && Math.abs(lp.y - it.y) < reach) return 't';
    if (inX && Math.abs(lp.y - (it.y + it.h)) < reach) return 'b';
    return null;
  };

  const startAction = (e: React.PointerEvent, w: Pt) => {
    const pid = e.pointerId;
    const hit = pageAtWorld(w);
    if (!hit) {
      if (inAddTile(w)) actionRef.current = { kind: 'tap', pid, start: w, at: w, target: 'add', top: 0 };
      return;
    }
    const { page, top, local: lp } = hit;
    // Selection handles work whatever tool is active.
    const crop = cropEdgeAt(page.id, lp);
    if (crop) {
      const it = docs.current.get(page.id)!.items.find((i) => i.id === cropRef.current)!;
      actionRef.current = { kind: 'crop', pid, edge: crop, start: lp, orig: it };
      return;
    }
    const handle = tool === 'lasso' || selRef.current ? handleAt(page.id, lp) : null;
    if (handle) {
      const box = selectionBox(selRef.current)!;
      actionRef.current = { kind: 'xform', pid, mode: handle, start: lp, center: box.center };
      setXform({ ...IDENTITY, cx: box.center.x, cy: box.center.y });
      return;
    }
    switch (tool) {
      case 'pen':
      case 'highlighter': {
        const ink = settings[tool];
        const edge = rulerEdgeAt(w, top);
        const p0 = edge ? project(edge, lp) : lp;
        actionRef.current = {
          kind: 'draw',
          pid,
          pageId: page.id,
          top,
          edge,
          hold: lp,
          stroke: {
            id: uid(),
            pageId: page.id,
            z: nextZ(),
            tool,
            color: ink.color,
            width: ink.width,
            points: [[p0.x, p0.y, pressureOf(e)]],
            simulate: e.pointerType !== 'pen',
          },
        };
        armHold();
        break;
      }
      case 'eraser': {
        const a: Action = { kind: 'erase', pid, removed: new Map(), pieces: new Map() };
        actionRef.current = a;
        eraseAt(a, w);
        break;
      }
      case 'lasso': {
        setSelection(null);
        actionRef.current = { kind: 'lasso', pid, pageId: page.id, top, poly: [[lp.x, lp.y]] };
        break;
      }
      case 'text':
        actionRef.current = { kind: 'tap', pid, start: w, at: w, target: 'text', pageId: page.id, top };
        break;
    }
    scheduleDraw(false);
  };

  const project = (edge: Edge, p: Pt): Pt => {
    const t = (p.x - edge.o[0]) * edge.u[0] + (p.y - edge.o[1]) * edge.u[1];
    return { x: edge.o[0] + t * edge.u[0], y: edge.o[1] + t * edge.u[1] };
  };

  /** Starts the "hold still to snap to a shape" timer. */
  const armHold = () => {
    clearTimeout(holdTimer.current);
    if (!getSettings().shapeSnap) return;
    holdTimer.current = setTimeout(() => {
      const a = actionRef.current;
      if (a?.kind !== 'draw' || a.snapped || a.edge) return;
      const shape = recognizeShape(a.stroke.points);
      if (!shape) return;
      a.snapped = true;
      a.stroke.points = shape.points;
      a.stroke.simulate = false;
      navigator.vibrate?.(8);
      scheduleDraw(false);
    }, HOLD_MS);
  };

  /**
   * The Pencil came down while a hand was already on the screen: that touch was a palm.
   * Forget it, undo whatever it drew or scrolled, and put the page back where it was.
   */
  const rejectPalms = () => {
    const ids = [...pointers.current].filter(([, p]) => p.type === 'touch').map(([id]) => id);
    if (!ids.length) return;
    const a = actionRef.current;
    if (a && ids.includes(a.pid)) cancelAction();
    for (const id of ids) pointers.current.delete(id);
    gestureRef.current = null;
    stopInertia();
    if (viewBeforeTouch.current) setView(viewBeforeTouch.current);
    viewBeforeTouch.current = null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch') {
      if (lockedRef.current) return;
      // Palm rejection: ignore touches while the Pencil is down, hovering just above
      // the screen, or was lifted a moment ago (the hand resting between words).
      if (penDown.current || performance.now() - penSeen.current < PALM_WINDOW_MS) return;
      if (!touches().length) viewBeforeTouch.current = { ...viewRef.current };
    }
    if (e.pointerType === 'pen') rejectPalms();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    stopInertia();
    commitEditing();
    setPopover(null);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Capture can fail (e.g. pointer already gone); drawing still works without it.
    }
    const p = local(e);
    pointers.current.set(e.pointerId, { ...p, type: e.pointerType });
    hoverRef.current = null;

    if (e.pointerType === 'touch' && rulerRef.current && onRuler(toWorld(p)) && !actionRef.current) {
      startGesture();
      return;
    }
    if (e.pointerType === 'touch') {
      const fingerCanAct = (settings.fingerDraw || tool === 'text') && touches().length === 1 && !actionRef.current;
      if (!fingerCanAct) {
        // A second finger turns a finger-stroke into pan/zoom.
        if (actionRef.current && pointers.current.get(actionRef.current.pid)?.type === 'touch') cancelAction();
        startGesture();
        return;
      }
    }
    if (e.pointerType === 'pen') {
      penDown.current = true;
      inkStats.current.down++;
      const c = cancelled.current;
      if (c && !actionRef.current && performance.now() - c.t < RESUME_MS && Math.hypot(p.x - c.at.x, p.y - c.at.y) < RESUME_PX) {
        // The system interrupted this stroke a moment ago: keep drawing it.
        clearTimeout(c.timer);
        cancelled.current = null;
        inkStats.current.resumed++;
        const w = toWorld(p);
        c.a.stroke.points.push([w.x, w.y - c.a.top, pressureOf(e)]);
        actionRef.current = { ...c.a, pid: e.pointerId };
        scheduleDraw(false);
        return;
      }
    }
    if (actionRef.current) return; // one drawing pointer at a time
    startAction(e, toWorld(p));
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rec = pointers.current.get(e.pointerId);
    if (!rec) {
      // Hovering (Pencil hover or mouse): show where the ink will land.
      if (e.pointerType !== 'touch') {
        if (e.pointerType === 'pen') penSeen.current = performance.now();
        hoverRef.current = toWorld(local(e));
        scheduleDraw(false);
      }
      return;
    }
    const lp = local(e);
    rec.x = lp.x;
    rec.y = lp.y;
    const a = actionRef.current;
    if (!a || a.pid !== e.pointerId) {
      if (e.pointerType === 'touch') moveGesture();
      return;
    }
    const native = e.nativeEvent;
    const coalesced = native.getCoalescedEvents?.() ?? [];
    if (e.pointerType === 'pen') {
      inkStats.current.moves++;
      inkStats.current.coalesced += coalesced.length;
    }
    for (const ev of coalesced.length ? coalesced : [native]) {
      const w = toWorld(local(ev));
      if (a.kind === 'draw') {
        if (a.snapped) continue;
        const p = { x: w.x, y: w.y - a.top };
        const q = a.edge ? project(a.edge, p) : p;
        a.stroke.points.push([q.x, q.y, pressureOf(ev)]);
        // Moving more than a little restarts the hold timer.
        if (a.hold && Math.hypot(p.x - a.hold.x, p.y - a.hold.y) > 4 / viewRef.current.s) {
          a.hold = p;
          armHold();
        }
      } else if (a.kind === 'erase') eraseAt(a, w);
      else if (a.kind === 'lasso') a.poly.push([w.x, w.y - a.top]);
      else if (a.kind === 'xform') {
        const sel = selRef.current;
        if (!sel) continue;
        const p = { x: w.x, y: w.y - topOf(sel.pageId) };
        const c = a.center;
        const base = { ...IDENTITY, cx: c.x, cy: c.y };
        if (a.mode === 'move') setXform({ ...base, dx: p.x - a.start.x, dy: p.y - a.start.y });
        else if (a.mode === 'scale') {
          const s0 = Math.hypot(a.start.x - c.x, a.start.y - c.y) || 1;
          setXform({ ...base, s: clamp(Math.hypot(p.x - c.x, p.y - c.y) / s0, 0.1, 10) });
        } else {
          let rot = Math.atan2(p.y - c.y, p.x - c.x) - Math.atan2(a.start.y - c.y, a.start.x - c.x);
          const step = Math.PI / 12;
          const near = Math.round(rot / step) * step;
          if (Math.abs(rot - near) < 0.05) rot = near;
          setXform({ ...base, rot });
        }
      } else if (a.kind === 'crop') {
        const sel = selRef.current;
        if (sel) cropPreview.current = cropItem(a.orig, a.edge, w.x - a.start.x, w.y - topOf(sel.pageId) - a.start.y);
      } else if (a.kind === 'tap') a.at = w;
    }
    if (a.kind === 'xform' || a.kind === 'crop') scheduleDraw(true);
    else if (a.kind !== 'erase') scheduleDraw(false);
  };

  /** Crops an image by dragging one edge by (dx, dy) page units. */
  const cropItem = (it: Item, edge: 'l' | 'r' | 't' | 'b', dx: number, dy: number): Item => {
    const c = it.crop ?? { x: 0, y: 0, w: 1, h: 1 };
    const fullW = it.w / c.w;
    const fullH = it.h / c.h;
    const left = it.x - c.x * fullW;
    const topEdge = it.y - c.y * fullH;
    const MIN = 24;
    let { x, y, w, h } = it;
    if (edge === 'l') {
      const nx = clamp(it.x + dx, left, it.x + it.w - MIN);
      w = it.x + it.w - nx;
      x = nx;
    } else if (edge === 'r') w = clamp(it.w + dx, MIN, left + fullW - it.x);
    else if (edge === 't') {
      const ny = clamp(it.y + dy, topEdge, it.y + it.h - MIN);
      h = it.y + it.h - ny;
      y = ny;
    } else h = clamp(it.h + dy, MIN, topEdge + fullH - it.y);
    return { ...it, x, y, w, h, crop: { x: (x - left) / fullW, y: (y - topEdge) / fullH, w: w / fullW, h: h / fullH } };
  };

  const addNewPage = async (scroll: boolean) => {
    if (!notebookId) return;
    const list = pagesRef.current;
    await addPage(notebookId, list.at(-1)?.template ?? 'lined');
    if (scroll) pendingScroll.current = list.length;
  };

  const finishTap = (pageId: string, lp: Pt) => {
    const d = docs.current.get(pageId);
    if (!d) return;
    const page = pagesRef.current.find((p) => p.id === pageId) ?? { template: 'lined' as const };
    const texts = [...d.items].reverse().filter((it) => it.type === 'text');
    let item: Item;
    let caret: number;
    const hit = texts.find((it) => pointInRect(lp.x, lp.y, it, 8));
    // A tap a line or two under a text box carries on typing in it rather than starting a new one.
    const above = hit
      ? undefined
      : texts.find((it) => {
          const gap = lp.y - (it.y + it.h);
          return gap >= 0 && gap < textLine(it) * 3 && lp.x > it.x - 40 && lp.x < it.x + it.w;
        });
    if (hit) {
      item = { ...hit };
      caret = caretAt(hit, lp.x, lp.y);
    } else if (above) {
      const rows = Math.floor((lp.y - (above.y + above.h)) / textLine(above)) + 1;
      item = { ...above, data: above.data + '\n'.repeat(rows), h: above.h + rows * textLine(above) };
      caret = item.data.length;
    } else {
      item = { id: uid(), pageId, z: nextZ(), type: 'text', ...newTextBox(page, lp), h: 0, data: '' };
      item.h = textLine(item);
      caret = 0;
    }
    // Focus synchronously inside the user gesture so iPadOS shows the keyboard / Scribble.
    flushSync(() => setEditing(item));
    const ta = textareaRef.current;
    ta?.focus();
    ta?.setSelectionRange(caret, caret);
  };

  const finishAction = (a: Action) => {
    clearTimeout(holdTimer.current);
    switch (a.kind) {
      case 'draw': {
        const stroke = { ...a.stroke, points: a.stroke.points.slice() };
        const commit = (d: PageDoc) => applyHistory([{ doc: d, change: { ...emptyChange(), strokesAfter: [stroke] } }]);
        const d = docs.current.get(a.pageId);
        if (d) commit(d);
        else ensureDoc(a.pageId).then(commit);
        const list = pagesRef.current;
        const page = list.find((p) => p.id === a.pageId);
        const b = strokeBounds(stroke);
        if (page && isCanvas.current) {
          // Canvas notebooks grow downwards as you write near the bottom.
          if (b.y + b.h > pageH(page) - 320) db.pages.update(page.id, { height: pageH(page) + PAGE_H / 2, updatedAt: Date.now() });
        } else if (page && list.at(-1)?.id === a.pageId && b.y + b.h > pageH(page) * 0.85) {
          // Writing near the bottom of the last page adds the next page automatically.
          addNewPage(false);
        }
        break;
      }
      case 'erase': {
        const byDoc = new Map<PageDoc, ReturnType<typeof emptyChange>>();
        const get = (doc: PageDoc) => byDoc.get(doc) ?? byDoc.set(doc, emptyChange()).get(doc)!;
        for (const { doc, stroke } of a.removed.values()) get(doc).strokesBefore.push(stroke);
        for (const { doc, orig, parts } of a.pieces.values()) {
          const c = get(doc);
          c.strokesBefore.push(orig);
          c.strokesAfter.push(...parts);
        }
        hidden.current.clear();
        tempStrokes.current.clear();
        applyHistory([...byDoc].map(([doc, change]) => ({ doc, change })));
        break;
      }
      case 'lasso': {
        const d = docs.current.get(a.pageId);
        if (!d || a.poly.length < 3) break;
        const strokes = new Set(d.strokes.filter((s) => strokeInLasso(s, a.poly)).map((s) => s.id));
        const items = new Set(d.items.filter((i) => rectCenterInLasso(i, a.poly)).map((i) => i.id));
        setSelection(strokes.size || items.size ? { pageId: a.pageId, strokes, items } : null);
        break;
      }
      case 'xform': {
        const t = xformRef.current;
        setXform(null);
        const sel = selRef.current;
        const d = sel && docs.current.get(sel.pageId);
        const noop = !t || (Math.abs(t.dx) + Math.abs(t.dy) < 0.5 && Math.abs(t.s - 1) < 0.005 && Math.abs(t.rot) < 0.002);
        if (sel && d && !noop) {
          const sb = d.strokes.filter((s) => sel.strokes.has(s.id));
          const ib = d.items.filter((i) => sel.items.has(i.id));
          applyHistory([
            {
              doc: d,
              change: { strokesBefore: sb, strokesAfter: sb.map((s) => xformStroke(s, t!)), itemsBefore: ib, itemsAfter: ib.map((i) => xformItem(i, t!)) },
            },
          ]);
        }
        break;
      }
      case 'crop': {
        const next = cropPreview.current;
        cropPreview.current = null;
        const sel = selRef.current;
        const d = sel && docs.current.get(sel.pageId);
        if (d && next) applyHistory([{ doc: d, change: { ...emptyChange(), itemsBefore: [a.orig], itemsAfter: [next] } }]);
        break;
      }
      case 'tap':
        if (dist(a.start, a.at) * viewRef.current.s > 10) break;
        if (a.target === 'add') addNewPage(false);
        else if (a.pageId) finishTap(a.pageId, { x: a.start.x, y: a.start.y - a.top });
        break;
    }
    scheduleDraw(true);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointers.current.delete(e.pointerId)) return;
    if (e.pointerType === 'pen') {
      penDown.current = false;
      penSeen.current = performance.now();
    }
    if (e.pointerType === 'touch' && !touches().length) viewBeforeTouch.current = null;
    if (e.pointerType === 'pen') {
      if (e.type === 'pointercancel') inkStats.current.cancel++;
      else inkStats.current.up++;
    }
    const a = actionRef.current;
    if (a && a.pid === e.pointerId) {
      actionRef.current = null;
      clearTimeout(holdTimer.current);
      if (e.type === 'pointercancel' && e.pointerType === 'pen' && a.kind === 'draw') {
        // Keep the stroke open briefly: the Pencil usually comes straight back down.
        const prev = cancelled.current;
        if (prev) {
          clearTimeout(prev.timer);
          finishAction(prev.a);
        }
        const at = local(e);
        cancelled.current = {
          a,
          t: performance.now(),
          at,
          timer: setTimeout(() => {
            const c = cancelled.current;
            cancelled.current = null;
            if (c) finishAction(c.a);
          }, RESUME_MS),
        };
        return;
      }
      if (e.pointerType === 'pen' && a.kind === 'draw') {
        inkStats.current.strokes++;
        inkStats.current.lastPts = a.stroke.points.length;
      }
      const wasCancelled = e.type === 'pointercancel' && a.kind !== 'draw' && a.kind !== 'erase';
      if (wasCancelled) {
        actionRef.current = a;
        cancelAction();
      } else finishAction(a);
    } else if (e.pointerType === 'touch') {
      const wasPan = gestureRef.current && gestureRef.current.d === undefined;
      startGesture();
      const tr = panTrack.current;
      if (wasPan && !touches().length && performance.now() - tr.t < 80 && Math.hypot(tr.vx, tr.vy) > 0.3) {
        startInertia(tr.vx, tr.vy);
      }
    }
  };

  // ---------- commands ----------

  const deleteSelection = () => {
    const sel = selRef.current;
    const d = sel && docs.current.get(sel.pageId);
    if (!sel || !d) return;
    applyHistory([
      {
        doc: d,
        change: {
          ...emptyChange(),
          strokesBefore: d.strokes.filter((s) => sel.strokes.has(s.id)),
          itemsBefore: d.items.filter((i) => sel.items.has(i.id)),
        },
      },
    ]);
    setSelection(null);
  };

  const selected = () => {
    const sel = selRef.current;
    const d = sel && docs.current.get(sel.pageId);
    if (!sel || !d) return null;
    return { sel, d, strokes: d.strokes.filter((s) => sel.strokes.has(s.id)), items: d.items.filter((i) => sel.items.has(i.id)) };
  };

  /** Adds copies of strokes / items to a page (images get their own copy of the picture). */
  const placeCopies = async (pageId: string, strokes: Stroke[], items: Item[], dx: number, dy: number) => {
    const d = await ensureDoc(pageId);
    const t = { ...IDENTITY, dx, dy };
    const ns = strokes.map((s) => ({ ...xformStroke(s, t), width: s.width, id: uid(), pageId, z: nextZ() }));
    const ni: Item[] = [];
    for (const i of items) ni.push({ ...xformItem(i, t), id: uid(), pageId, z: nextZ(), data: i.type === 'image' ? await copyAsset(i.data) : i.data });
    applyHistory([{ doc: d, change: { ...emptyChange(), strokesAfter: ns, itemsAfter: ni } }]);
    setToolState('lasso');
    setSelection({ pageId, strokes: new Set(ns.map((s) => s.id)), items: new Set(ni.map((i) => i.id)) });
  };

  const duplicateSelection = () => {
    const s = selected();
    if (s) placeCopies(s.sel.pageId, s.strokes, s.items, 24, 24);
  };

  const copySelection = () => {
    const s = selected();
    if (!s) return;
    clipboard = { strokes: s.strokes, items: s.items, pageId: s.sel.pageId };
    setHasClip(true);
    flash('Copied');
  };

  const cutSelection = () => {
    copySelection();
    deleteSelection();
  };

  /** Pastes into the page in view: in the same spot (nudged) on the source page, else centred in view. */
  const paste = () => {
    const clip = clipboard;
    const page = pagesRef.current[currentRef.current];
    if (!clip || !page) return;
    const r = unionRect([...clip.strokes.map(strokeBounds), ...clip.items]);
    if (!r) return;
    let dx = 24;
    let dy = 24;
    if (page.id !== clip.pageId) {
      const { w: vw, h: vh } = sizeRef.current;
      const c = toWorld({ x: vw / 2, y: vh / 2 });
      const top = layout.current.tops[currentRef.current] ?? 0;
      const cx = clamp(c.x, r.w / 2, pageW(page) - r.w / 2);
      const cy = clamp(c.y - top, r.h / 2, pageH(page) - r.h / 2);
      dx = cx - (r.x + r.w / 2);
      dy = cy - (r.y + r.h / 2);
    }
    placeCopies(page.id, clip.strokes, clip.items, dx, dy);
  };

  /** Lassoed handwriting → a typed text box (AI). */
  const convertSelection = async () => {
    const s = selected();
    if (!s || !s.strokes.length) return;
    const blocked = aiBlocker();
    if (blocked) return flash(blocked);
    const r = unionRect(s.strokes.map(strokeBounds))!;
    const scale = Math.min(2, 1600 / Math.max(r.w, r.h));
    const c = document.createElement('canvas');
    c.width = Math.ceil((r.w + 40) * scale);
    c.height = Math.ceil((r.h + 40) * scale);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.scale(scale, scale);
    ctx.translate(20 - r.x, 20 - r.y);
    for (const st of s.strokes) drawStroke(ctx, { ...st, color: st.tool === 'highlighter' ? st.color : '#111827' });
    flash('Converting handwriting…');
    try {
      const text = await convertInk(c);
      if (!text) return flash('No text found in the selection.');
      const lh = pagesRef.current.find((p) => p.id === s.sel.pageId)?.lineGap ?? LINE_GAP;
      const item: Item = {
        id: uid(),
        pageId: s.sel.pageId,
        z: nextZ(),
        type: 'text',
        x: r.x,
        y: r.y,
        w: Math.max(200, r.w),
        h: 0,
        data: text,
        lh,
      };
      item.h = textHeight(item);
      applyHistory([{ doc: s.d, change: { ...emptyChange(), strokesBefore: s.strokes, itemsAfter: [item] } }]);
      setSelection(null);
      setToast('');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Conversion failed');
    }
  };

  const readPage = async () => {
    const page = pagesRef.current[currentRef.current];
    if (!page) return;
    const blocked = aiBlocker();
    if (blocked) return flash(blocked);
    flash('Reading handwriting…');
    try {
      await docs.current.get(page.id)?.saving;
      const text = await transcribePage(page.id);
      flash(text ? 'Handwriting saved for search.' : 'No handwriting found on this page.');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Reading failed');
    }
  };

  const toggleLock = () => {
    const next = !lockedRef.current;
    lockedRef.current = next;
    setLocked(next);
    if (next) {
      // Drop any finger already on the page, as if the Pencil had come down.
      rejectPalms();
      flash('Page locked: only the Pencil writes. Tap the lock to scroll again.');
    }
  };

  const toggleRuler = () => {
    if (rulerRef.current) rulerRef.current = null;
    else {
      const { w: vw, h: vh } = sizeRef.current;
      const c = toWorld({ x: vw / 2, y: vh / 2 });
      rulerRef.current = { x: c.x, y: c.y, angle: -Math.PI / 12 };
    }
    setRulerState(!!rulerRef.current);
    scheduleDraw(false);
  };

  const recolorSelection = (color: string) => {
    const sel = selRef.current;
    const d = sel && docs.current.get(sel.pageId);
    if (!sel || !d) return;
    const before = d.strokes.filter((s) => sel.strokes.has(s.id) && s.tool === 'pen');
    applyHistory([{ doc: d, change: { ...emptyChange(), strokesBefore: before, strokesAfter: before.map((s) => ({ ...s, color })) } }]);
  };

  const undo = () => {
    commitEditing();
    setSelection(null);
    history.current.undo();
    bump();
  };

  const redo = () => {
    setSelection(null);
    history.current.redo();
    bump();
  };

  const insertImage = async (file: File) => {
    const list = pagesRef.current;
    const page = list[currentRef.current];
    if (!page) return;
    const d = await ensureDoc(page.id);
    const asset = await addImageAsset(file);
    const w = Math.min(600, asset.width);
    const h = (w * asset.height) / asset.width;
    const { w: vw, h: vh } = sizeRef.current;
    const c = toWorld({ x: vw / 2, y: vh / 2 });
    const top = layout.current.tops[currentRef.current] ?? 0;
    const item: Item = {
      id: uid(),
      pageId: page.id,
      z: nextZ(),
      type: 'image',
      x: clamp(c.x - w / 2, 0, pageW(page) - w),
      y: clamp(c.y - top - h / 2, 0, pageH(page) - h),
      w,
      h,
      data: asset.id,
    };
    applyHistory([{ doc: d, change: { ...emptyChange(), itemsAfter: [item] } }]);
    setToolState('lasso');
    setSelection({ pageId: page.id, strokes: new Set(), items: new Set([item.id]) });
  };

  // ---------- render ----------

  // Before the early returns below: hooks must run in the same order on every render.
  useAccent(notebook?.color);

  if (pages === undefined) {
    return <div className="fixed inset-0 grid place-items-center text-sm opacity-60">Loading…</div>;
  }
  if (!pages.length) {
    return (
      <div className="p-8">
        Page not found. <Link className="text-blue-600 underline" href="/">Back to library</Link>
      </div>
    );
  }

  const list = pages ?? [];
  const currentPage = list[current];
  const curSection = currentPage ? sectionOfPage(list, currentPage.id) : undefined;
  const isInk = tool === 'pen' || tool === 'highlighter';
  const ink = isInk ? settings[tool] : settings.pen;
  const widths = tool === 'highlighter' ? HL_WIDTHS : PEN_WIDTHS;
  const colors = tool === 'highlighter' ? HL_COLORS : PEN_COLORS;
  const tops = layout.current.tops;
  const textItems = list.flatMap((p, i) =>
    (docs.current.get(p.id)?.items ?? [])
      .filter((it) => it.type === 'text' && it.id !== editing?.id)
      .map((it) => ({ it: xformState && selection?.items.has(it.id) ? xformItem(it, xformState) : it, top: tops[i] ?? 0 })),
  );
  const editingTop = editing ? (tops[Math.max(0, list.findIndex((p) => p.id === editing.pageId))] ?? 0) : 0;
  const sel1 = selection && selection.items.size === 1 && !selection.strokes.size ? docs.current.get(selection.pageId)?.items.find((i) => selection.items.has(i.id)) : undefined;
  const canCrop = sel1?.type === 'image' && !sel1.rot;
  const canConvert = !!selection?.strokes.size && sync.ai;
  const isCanvasNb = notebook?.kind === 'canvas';
  const landscape = !!currentPage && pageW(currentPage) > PAGE_W;

  const iconBtn =
    'h-10 w-10 shrink-0 rounded-xl grid place-items-center text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition disabled:opacity-30 disabled:pointer-events-none';
  const activeBtn = 'bg-blue-500/15 text-blue-600 dark:text-blue-400';
  const panel =
    'rounded-2xl bg-white/95 dark:bg-slate-800/95 backdrop-blur shadow-xl ring-1 ring-black/5 dark:ring-white/10';
  const sep = <span className="w-px h-6 bg-black/10 dark:bg-white/15 mx-1 shrink-0" />;
  const swatch = (c: string, selected: boolean, size = 26) => (
    <span
      className={`block rounded-full ring-1 ring-black/15 dark:ring-white/30 ${selected ? 'outline-2 outline-offset-2 outline-blue-500' : ''}`}
      style={{ background: c, width: size, height: size }}
    />
  );

  return (
    <div className="fixed inset-0 flex flex-col no-select bg-slate-100 dark:bg-slate-950">
      {!focus && (
        <header className="flex items-center gap-1 px-2 h-12 shrink-0 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-black/5 dark:border-white/10 box-content pt-[env(safe-area-inset-top)]">
          <Link href={notebookId ? `/notebook?id=${notebookId}` : '/'} className={iconBtn} title="Back to notebook">
            <BackIcon />
          </Link>
          <button
            className={`h-9 pl-2 pr-2.5 rounded-lg flex items-center gap-1.5 text-sm font-medium ${settings.sidebar ? activeBtn : 'text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10'}`}
            title={settings.sidebar ? 'Hide pages' : 'Show pages'}
            aria-pressed={settings.sidebar}
            onClick={() => setSettings({ sidebar: !settings.sidebar })}
          >
            <GridIcon size={18} />
            <span className="tabular-nums">{list.length || ''}</span>
          </button>
          <div className="min-w-0 ml-1 leading-tight">
            <div className="display text-sm font-semibold truncate">{notebook?.title ?? ''}</div>
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              {curSection?.startId && (
                <>
                  <span className="h-2 w-2 rounded-full" style={{ background: curSection.color }} />
                  <span className="truncate max-w-40">{curSection.name}</span>
                  <span>·</span>
                </>
              )}
              {list.length ? `Page ${current + 1} of ${list.length}` : ''}
            </div>
          </div>
          <div className="ml-auto flex items-center gap-1">
            <button className={iconBtn} title="Focus mode" onClick={() => setFocus(true)}>
              <FocusIcon />
            </button>
            <button
              className={`${iconBtn} ${popover === 'more' ? activeBtn : ''}`}
              title="More"
              onClick={() => setPopover((p) => (p === 'more' ? null : 'more'))}
            >
              <MoreIcon />
            </button>
          </div>
        </header>
      )}

      <div className="relative flex flex-1 min-h-0">
        {settings.sidebar && !focus && (
          <aside className="w-40 shrink-0 overflow-y-auto border-r border-black/5 dark:border-white/10 bg-white/70 dark:bg-slate-900/70">
            <div className="sticky top-0 z-10 flex items-center gap-2 px-3 h-11 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-black/5 dark:border-white/10">
              <span className="text-sm font-semibold">Pages</span>
              <span className="rounded-full bg-black/5 dark:bg-white/10 px-1.5 text-xs tabular-nums text-slate-500">{list.length}</span>
              <button
                className="ml-auto h-7 w-7 grid place-items-center rounded-lg text-slate-500 hover:bg-black/5 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white"
                title="Hide pages"
                aria-label="Hide pages"
                onClick={() => setSettings({ sidebar: false })}
              >
                <BackIcon size={16} />
              </button>
            </div>
            <div className="p-3 space-y-4">
            {list.map((p, i) => (
              <button key={p.id} className="block w-full text-center" onClick={() => scrollToPage(i)}>
                {p.section && (
                  <span className="flex items-center gap-1.5 mb-1.5 pt-1 text-left text-xs font-semibold border-b-2 pb-1" style={{ borderColor: p.section.color }}>
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: p.section.color }} />
                    <span className="truncate">{p.section.name}</span>
                  </span>
                )}
                <PageThumb
                  page={p}
                  scale={0.2}
                  className={`rounded-md shadow-sm transition ${i === current ? 'ring-[3px] ring-blue-500 ring-offset-2 ring-offset-white dark:ring-offset-slate-900' : 'ring-1 ring-black/10 hover:ring-black/25'}`}
                />
                <span
                  className={`mt-1.5 inline-block min-w-6 rounded-full px-1.5 text-xs tabular-nums ${i === current ? 'bg-blue-600 text-white font-semibold' : 'text-slate-500'}`}
                >
                  {i + 1}
                </span>
              </button>
            ))}
            <button
              className="w-full aspect-[3/4] rounded-md border-2 border-dashed border-slate-300 dark:border-slate-600 grid place-items-center text-slate-400 hover:text-blue-500 hover:border-blue-400"
              title="Add page"
              onClick={() => addNewPage(true)}
            >
              <PlusIcon size={24} />
            </button>
            </div>
          </aside>
        )}

        <div ref={wrapRef} className="relative flex-1 overflow-hidden">
          <canvas ref={baseRef} className="absolute inset-0" />
          <canvas
            ref={liveRef}
            className="absolute inset-0 touch-none select-none"
            style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={() => {
              hoverRef.current = null;
              scheduleDraw(false);
            }}
            onContextMenu={(e) => e.preventDefault()}
          />
          {inkDebug && (
            <div className="pointer-events-none absolute bottom-2 left-2 z-20 rounded-lg bg-black/75 px-2.5 py-1.5 font-mono text-[11px] text-white">{inkDebug}</div>
          )}
          <div ref={overlayRef} className="absolute left-0 top-0 origin-top-left pointer-events-none" style={{ width: layout.current.maxW }}>
            {textItems.map(({ it, top }) => {
              return (
                <div
                  key={it.id}
                  className="absolute whitespace-pre-wrap break-words text-gray-900"
                  style={{
                    left: it.x,
                    top: top + it.y,
                    width: it.w,
                    fontSize: textSize(it),
                    lineHeight: `${textLine(it)}px`,
                    fontFamily: TEXT_FONT,
                  }}
                >
                  {it.data}
                </div>
              );
            })}
            {editing && (
              <>
                {/* A faint bar beside the text marks the box being typed in; the box itself is invisible. */}
                <div
                  className="absolute rounded-full bg-blue-400/50"
                  style={{ left: editing.x - 10, top: editingTop + editing.y + 4, width: 3, height: editing.h - 8 }}
                />
                <textarea
                  ref={textareaRef}
                  value={editing.data}
                  onChange={(e) => {
                    const ta = e.target;
                    const lh = textLine(editing);
                    // Measure the content, not the current box, so the box can shrink as well as grow.
                    ta.style.height = '0px';
                    const h = Math.max(lh, Math.ceil(ta.scrollHeight / lh - 0.05) * lh);
                    ta.style.height = `${h}px`;
                    setEditing({ ...editing, data: ta.value, h });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') e.currentTarget.blur();
                  }}
                  onBlur={commitEditing}
                  spellCheck
                  className="absolute pointer-events-auto resize-none overflow-hidden bg-transparent outline-none p-0 border-0 text-gray-900 caret-blue-600 select-text"
                  style={{
                    left: editing.x,
                    top: editingTop + editing.y,
                    width: editing.w,
                    height: editing.h,
                    fontSize: textSize(editing),
                    lineHeight: `${textLine(editing)}px`,
                    fontFamily: TEXT_FONT,
                  }}
                />
              </>
            )}
          </div>

          {/* Floating tool palette */}
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-1.5rem)]">
            <div className={`${panel} tool-icons flex items-center gap-0.5 px-1.5 py-1 overflow-x-auto`}>
              {focus && (
                <>
                  <button className={iconBtn} title="Exit focus mode" onClick={() => setFocus(false)}>
                    <UnfocusIcon />
                  </button>
                  {sep}
                </>
              )}
              <button className={iconBtn} title="Undo (⌘Z)" disabled={!history.current.canUndo} onClick={undo}>
                <UndoIcon />
              </button>
              <button className={iconBtn} title="Redo (⇧⌘Z)" disabled={!history.current.canRedo} onClick={redo}>
                <RedoIcon />
              </button>
              {sep}
              {TOOLS.map(({ id, label, Icon }) => (
                <button key={id} title={label} className={`${iconBtn} ${tool === id ? activeBtn : ''}`} onClick={() => onToolButton(id)}>
                  <Icon size={21} />
                </button>
              ))}
              <button title="Ruler (move and rotate it with your fingers)" className={`${iconBtn} ${ruler ? activeBtn : ''}`} onClick={toggleRuler}>
                <RulerIcon size={21} />
              </button>
              <button
                title={locked ? 'Unlock page (let fingers scroll and zoom)' : 'Lock page (ignore palm and fingers while writing)'}
                aria-pressed={locked}
                className={`${iconBtn} ${locked ? activeBtn : ''}`}
                onClick={toggleLock}
              >
                {locked ? <LockIcon size={21} /> : <UnlockIcon size={21} />}
              </button>
              {hasClip && (
                <button title="Paste (⌘V)" className={iconBtn} onClick={paste}>
                  <PasteIcon size={21} />
                </button>
              )}
              {isInk && (
                <>
                  {sep}
                  <button className="h-10 w-10 shrink-0 grid place-items-center" title="Colors & sizes" onClick={() => setPopover((p) => (p === 'ink' ? null : 'ink'))}>
                    {swatch(ink.color, popover === 'ink')}
                  </button>
                  {widths.map((w, wi) => (
                    <button
                      key={w}
                      title={`Size ${w}`}
                      className={`${iconBtn} ${ink.width === w ? activeBtn : ''}`}
                      onClick={() => setSettings({ [tool]: { ...ink, width: w } })}
                    >
                      <span className="rounded-full bg-current" style={{ width: [5, 9, 14][wi], height: [5, 9, 14][wi] }} />
                    </button>
                  ))}
                </>
              )}
              {settings.favorites.length > 0 && sep}
              {settings.favorites.map((f, i) => {
                const on = tool === f.tool && settings[f.tool].color === f.color && settings[f.tool].width === f.width;
                return (
                  <button
                    key={i}
                    title={`${f.tool === 'pen' ? 'Pen' : 'Highlighter'} favorite`}
                    className={`${iconBtn} ${on ? activeBtn : ''}`}
                    onClick={() => applyFavorite(f)}
                  >
                    <span
                      className={`block ring-1 ring-black/15 dark:ring-white/30 ${f.tool === 'highlighter' ? 'rounded-[3px] opacity-80' : 'rounded-full'}`}
                      style={{ background: f.color, width: f.tool === 'highlighter' ? 10 : 8 + f.width * 3, height: f.tool === 'highlighter' ? 18 : 8 + f.width * 3 }}
                    />
                  </button>
                );
              })}
            </div>

            {popover === 'ink' && isInk && (
              <div className={`${panel} mt-2 mx-auto w-80 p-4 space-y-4 text-sm`}>
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{tool === 'pen' ? 'Pen' : 'Highlighter'}</span>
                  <button className="h-8 w-8 grid place-items-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10" onClick={() => setPopover(null)}>
                    <CloseIcon size={16} />
                  </button>
                </div>
                <div className="grid grid-cols-6 gap-2.5">
                  {colors.map((c) => (
                    <button key={c} className="grid place-items-center" onClick={() => setSettings({ [tool]: { ...ink, color: c } })}>
                      {swatch(c, ink.color === c, 30)}
                    </button>
                  ))}
                  <label className="grid place-items-center cursor-pointer" title="Custom color">
                    <span className="block h-[30px] w-[30px] rounded-full ring-1 ring-black/15" style={{ background: 'conic-gradient(red, yellow, lime, aqua, blue, magenta, red)' }} />
                    <input type="color" className="sr-only" value={ink.color} onChange={(e) => setSettings({ [tool]: { ...ink, color: e.target.value } })} />
                  </label>
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wide text-slate-500 mb-2">Favorites</div>
                  <div className="flex flex-wrap gap-2">
                    {settings.favorites.map((f, i) => (
                      <span key={i} className="relative">
                        <button className="h-9 w-9 grid place-items-center rounded-lg ring-1 ring-black/10 dark:ring-white/15" onClick={() => applyFavorite(f)}>
                          <span className="block rounded-full" style={{ background: f.color, width: 6 + f.width * 3, height: 6 + f.width * 3 }} />
                        </button>
                        <button
                          className="absolute -top-1.5 -right-1.5 h-4 w-4 rounded-full bg-slate-500 text-white grid place-items-center"
                          title="Remove favorite"
                          onClick={() => setSettings({ favorites: settings.favorites.filter((_, j) => j !== i) })}
                        >
                          <CloseIcon size={10} />
                        </button>
                      </span>
                    ))}
                    <button
                      className="h-9 px-3 rounded-lg ring-1 ring-blue-500/50 text-blue-600 dark:text-blue-400 text-xs font-medium"
                      onClick={() => setSettings({ favorites: [...settings.favorites, { tool: tool as InkTool, ...ink }].slice(-8) })}
                    >
                      + Save current
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {popover === 'eraser' && tool === 'eraser' && (
            <div className={`${panel} absolute top-16 left-1/2 -translate-x-1/2 z-30 w-72 p-3 text-sm`}>
              <div className="text-xs uppercase tracking-wide text-slate-500 px-1 pb-2">Eraser</div>
              {(
                [
                  ['stroke', 'Stroke eraser', 'Removes whole strokes you touch'],
                  ['pixel', 'Pixel eraser', 'Removes only the ink under the eraser'],
                ] as const
              ).map(([m, label, hint]) => (
                <button
                  key={m}
                  className={`flex w-full flex-col items-start rounded-lg px-2 py-2 text-left ${settings.eraserMode === m ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400' : 'hover:bg-black/5 dark:hover:bg-white/10'}`}
                  onClick={() => {
                    setSettings({ eraserMode: m });
                    setPopover(null);
                  }}
                >
                  <span className="font-medium">{label}</span>
                  <span className="text-xs text-slate-500">{hint}</span>
                </button>
              ))}
            </div>
          )}

          {popover === 'more' && (
            <div className={`${panel} absolute right-3 top-3 z-30 w-72 p-3 space-y-1 text-sm`}>
              <div className="text-xs uppercase tracking-wide text-slate-500 px-2 pt-1 pb-2">Paper for this page</div>
              <div className="grid grid-cols-4 gap-1.5 px-1 pb-2">
                {TEMPLATES.map((t) => (
                  <button
                    key={t.id}
                    className={`rounded-lg px-1 py-2 text-xs leading-tight ring-1 ring-black/10 dark:ring-white/15 ${currentPage?.template === t.id ? 'bg-blue-500/15 text-blue-600 ring-blue-500' : ''}`}
                    onClick={() => currentPage && db.pages.update(currentPage.id, { template: t.id, updatedAt: Date.now() })}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5 px-1 pb-2">
                <span className="text-xs text-slate-500 w-16">Spacing</span>
                {GAP_SIZES.map((g) => (
                  <button
                    key={g.v}
                    className={`flex-1 rounded-lg py-1.5 text-xs ring-1 ring-black/10 dark:ring-white/15 ${(currentPage?.lineGap ?? 40) === g.v ? 'bg-blue-500/15 text-blue-600 ring-blue-500' : ''}`}
                    onClick={() => currentPage && db.pages.update(currentPage.id, { lineGap: g.v, updatedAt: Date.now() })}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
              {!isCanvasNb && (
                <div className="flex items-center gap-1.5 px-1 pb-2">
                  <span className="text-xs text-slate-500 w-16">Page</span>
                  {(['portrait', 'landscape'] as const).map((o) => (
                    <button
                      key={o}
                      className={`flex-1 rounded-lg py-1.5 text-xs capitalize ring-1 ring-black/10 dark:ring-white/15 ${(o === 'landscape') === landscape ? 'bg-blue-500/15 text-blue-600 ring-blue-500' : ''}`}
                      onClick={() =>
                        currentPage &&
                        db.pages.update(currentPage.id, {
                          width: o === 'landscape' ? PAGE_H : undefined,
                          height: o === 'landscape' ? PAGE_W : undefined,
                          updatedAt: Date.now(),
                        })
                      }
                    >
                      {o}
                    </button>
                  ))}
                </div>
              )}
              <MenuRow icon={<ImageIcon size={18} />} onClick={() => fileRef.current?.click()}>
                Insert image
              </MenuRow>
              <MenuRow icon={<FitIcon size={18} />} onClick={() => { fitWidth(); setPopover(null); }}>
                Fit page to width
              </MenuRow>
              {currentPage && !currentPage.section && !isCanvasNb && (
                <MenuRow
                  icon={<SectionIcon size={18} />}
                  onClick={() => {
                    setPopover(null);
                    const name = window.prompt('Section name (starts at this page)');
                    if (name?.trim()) startSection(currentPage.id, name);
                  }}
                >
                  Start a section at this page…
                </MenuRow>
              )}
              {sync.ai && (
                <MenuRow
                  icon={<SparkleIcon size={18} />}
                  onClick={() => {
                    setPopover(null);
                    readPage();
                  }}
                >
                  Read handwriting (for search)
                </MenuRow>
              )}
              <label className="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10">
                <ShapesIcon size={18} />
                <span className="flex-1">Snap to shapes when you hold</span>
                <input type="checkbox" checked={settings.shapeSnap} onChange={(e) => setSettings({ shapeSnap: e.target.checked })} />
              </label>
              <MenuRow
                icon={<DownloadIcon size={18} />}
                onClick={() => {
                  setPopover(null);
                  if (currentPage) exportPagePNG(currentPage.id, `${notebook?.title ?? 'note'} p${current + 1}`);
                }}
              >
                Export page as PNG
              </MenuRow>
              <label className="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10">
                <HandIcon size={18} />
                <span className="flex-1">Draw with finger</span>
                <input type="checkbox" checked={settings.fingerDraw} onChange={(e) => setSettings({ fingerDraw: e.target.checked })} />
              </label>
            </div>
          )}

          {selection && (
            <div className={`${panel} absolute bottom-6 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 px-2 py-1.5`}>
              {PEN_COLORS.slice(0, 6).map((c) => (
                <button key={c} className="h-9 w-9 grid place-items-center" title="Recolor" onClick={() => recolorSelection(c)}>
                  {swatch(c, false, 22)}
                </button>
              ))}
              {sep}
              <button className={iconBtn} title="Cut (⌘X)" onClick={cutSelection}>
                <CutIcon />
              </button>
              <button className={iconBtn} title="Copy (⌘C)" onClick={copySelection}>
                <PasteIcon />
              </button>
              <button className={iconBtn} title="Duplicate" onClick={duplicateSelection}>
                <CopyIcon />
              </button>
              {canCrop && (
                <button className={`${iconBtn} ${cropping ? activeBtn : ''}`} title="Crop image (drag the edges)" onClick={() => setCropping(cropping ? null : sel1!.id)}>
                  <CropIcon />
                </button>
              )}
              {canConvert && (
                <button className={iconBtn} title="Convert handwriting to text" onClick={convertSelection}>
                  <TextIcon />
                </button>
              )}
              <button className={`${iconBtn} text-red-600 dark:text-red-400`} title="Delete" onClick={deleteSelection}>
                <TrashIcon />
              </button>
            </div>
          )}

          {toast && (
            <div className="absolute bottom-24 left-1/2 -translate-x-1/2 z-30 rounded-xl bg-slate-900/90 text-white text-sm px-4 py-2 shadow-lg">{toast}</div>
          )}

          {focus && list.length > 0 && (
            <div className="absolute bottom-4 right-4 z-10 rounded-full bg-black/60 text-white text-xs px-3 py-1">
              {current + 1} / {list.length}
            </div>
          )}
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          setPopover(null);
          if (f) insertImage(f);
        }}
      />
    </div>
  );
}

function MenuRow({ icon, children, onClick }: { icon: ReactNode; children: ReactNode; onClick: () => void }) {
  return (
    <button className="flex w-full items-center gap-3 px-2 py-2 rounded-lg text-left hover:bg-black/5 dark:hover:bg-white/10" onClick={onClick}>
      {icon}
      {children}
    </button>
  );
}
