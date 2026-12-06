'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, nextZ, uid, type InkTool, type Item, type Page, type Stroke, type Template } from '@/lib/db';
import { History, PageDoc, emptyChange, type HistoryEntry } from '@/lib/pageDoc';
import {
  PAGE_H,
  PAGE_W,
  TEXT_LINE,
  TEXT_SIZE,
  drawLiveStroke,
  drawPaper,
  drawStroke,
  hitStroke,
  pointInRect,
  rectCenterInLasso,
  strokeBounds,
  strokeInLasso,
  translateStroke,
  unionRect,
  type Rect,
} from '@/lib/ink';
import { addImageAsset, addPage, getPages } from '@/lib/repo';
import { exportPagePNG } from '@/lib/files';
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
  CloseIcon,
  CopyIcon,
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
  PlusIcon,
  RedoIcon,
  SidebarIcon,
  TextIcon,
  TrashIcon,
  UndoIcon,
  UnfocusIcon,
} from './icons';

type Tool = 'pen' | 'highlighter' | 'eraser' | 'lasso' | 'text';
type View = { x: number; y: number; s: number };
type Pt = { x: number; y: number };
type Selection = { pageId: string; strokes: Set<string>; items: Set<string> };
type Action =
  | { kind: 'draw'; pid: number; pageId: string; top: number; stroke: Stroke }
  | { kind: 'erase'; pid: number; removed: Map<string, { doc: PageDoc; stroke: Stroke }> }
  | { kind: 'lasso'; pid: number; pageId: string; top: number; poly: number[][] }
  | { kind: 'move'; pid: number; start: Pt }
  | { kind: 'tap'; pid: number; start: Pt; at: Pt; target: 'text' | 'add'; pageId?: string; top: number };
type Gesture = { v: View; a: Pt; d?: number };

/** Pages are stacked vertically in one "world" coordinate space. */
const GAP = 40;
const STRIDE = PAGE_H + GAP;
const ADD_TILE_H = 160;
const MARGIN = 24;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 6;
const ERASER_R = 12;
const TEMPLATES: Template[] = ['blank', 'lined', 'grid', 'dotted'];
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
  // Wrapped so "still loading" (undefined) differs from "no such page" ({ page: undefined }).
  const start = useLiveQuery(async () => ({ page: await db.pages.get(startPageId) }), [startPageId]);
  const notebookId = start?.page?.notebookId;
  const notebook = useLiveQuery(() => (notebookId ? db.notebooks.get(notebookId) : undefined), [notebookId]);
  const pages = useLiveQuery(
    async () => (notebookId ? getPages(notebookId) : start ? [] : undefined),
    [notebookId, !!start],
  );

  const [tool, setToolState] = useState<Tool>('pen');
  const [popover, setPopover] = useState<null | 'ink' | 'more'>(null);
  const [selection, setSelectionState] = useState<Selection | null>(null);
  const [dragOffset, setDragOffset] = useState<Pt | null>(null);
  const [editing, setEditingState] = useState<Item | null>(null);
  const [current, setCurrent] = useState(0);
  const [focus, setFocus] = useState(false);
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
  const viewRef = useRef<View>({ x: 0, y: MARGIN, s: 1 });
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
  const hidden = useRef(new Set<string>());
  const hoverRef = useRef<Pt | null>(null);
  const selRef = useRef<Selection | null>(null);
  const dragRef = useRef<Pt | null>(null);
  const editingRef = useRef<Item | null>(null);
  const currentRef = useRef(0);
  const toolRef = useRef<Tool>('pen');
  const raf = useRef({ id: 0, base: false });
  toolRef.current = tool;

  // ---------- page geometry ----------

  const topOf = (pageId: string) => {
    const i = pagesRef.current.findIndex((p) => p.id === pageId);
    return i < 0 ? 0 : i * STRIDE;
  };

  const toWorld = (p: Pt): Pt => {
    const v = viewRef.current;
    return { x: (p.x - v.x) / v.s, y: (p.y - v.y) / v.s };
  };

  const pageAtWorld = (w: Pt) => {
    const list = pagesRef.current;
    const i = Math.floor(w.y / STRIDE);
    if (i < 0 || i >= list.length) return null;
    const top = i * STRIDE;
    if (w.y - top > PAGE_H) return null; // in the gap between pages
    return { page: list[i], index: i, top, local: { x: w.x, y: w.y - top } };
  };

  const inAddTile = (w: Pt) => {
    const top = pagesRef.current.length * STRIDE;
    return w.y >= top && w.y <= top + ADD_TILE_H && w.x >= 0 && w.x <= PAGE_W;
  };

  const visibleRange = () => {
    const n = pagesRef.current.length;
    const v = viewRef.current;
    const y0 = -v.y / v.s;
    const y1 = (sizeRef.current.h - v.y) / v.s;
    return { first: clamp(Math.floor(y0 / STRIDE), 0, n - 1), last: clamp(Math.floor(y1 / STRIDE), 0, n - 1) };
  };

  const clampView = (v: View): View => {
    const { w, h } = sizeRef.current;
    const contentH = (pagesRef.current.length * STRIDE + ADD_TILE_H) * v.s;
    const pw = PAGE_W * v.s;
    const x = pw <= w ? (w - pw) / 2 : clamp(v.x, w - pw - MARGIN, MARGIN);
    const y = clamp(v.y, Math.min(MARGIN, h - contentH - MARGIN), MARGIN);
    return { s: v.s, x, y };
  };

  const setView = (v: View) => {
    viewRef.current = clampView(v);
    scheduleDraw(true);
  };

  const scrollToPage = (i: number) => {
    const v = viewRef.current;
    setView({ ...v, y: MARGIN - i * STRIDE * v.s });
  };

  /** Scale so the page fills the width. Keeps the scroll position unless jumping to the current page. */
  const fitWidth = (keepScroll = false) => {
    autoFit.current = true;
    const { w } = sizeRef.current;
    const v = viewRef.current;
    const s = clamp((w - MARGIN * 2) / PAGE_W, MIN_ZOOM, 2);
    const y = keepScroll ? (v.y / v.s) * s : MARGIN - currentRef.current * STRIDE * s;
    setView({ s, x: 0, y });
  };

  // ---------- data loading ----------

  const loadAsset = (id?: string) => {
    if (!id || bitmaps.current.has(id)) return;
    bitmaps.current.set(id, null);
    db.assets.get(id).then(async (a) => {
      if (!a) return;
      bitmaps.current.set(id, await createImageBitmap(a.blob));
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

  const drawBase = () => {
    const ctx = baseRef.current?.getContext('2d');
    if (!ctx) return;
    applyView(ctx);
    const v = viewRef.current;
    if (overlayRef.current) overlayRef.current.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.s})`;
    const list = pagesRef.current;
    if (!list.length) return;
    const { first, last } = visibleRange();
    const sel = selRef.current;
    const drag = dragRef.current;
    for (let i = first; i <= last; i++) {
      const p = list[i];
      ctx.save();
      ctx.translate(0, i * STRIDE);
      drawPaper(ctx, p.template, p.backgroundId ? bitmaps.current.get(p.backgroundId) : null);
      const d = docs.current.get(p.id);
      if (d) {
        const moving = drag && sel?.pageId === p.id ? sel : null;
        for (const it of d.items) {
          const bmp = it.type === 'image' ? bitmaps.current.get(it.data) : null;
          if (!bmp) continue;
          const off = moving?.items.has(it.id) ? drag! : { x: 0, y: 0 };
          ctx.drawImage(bmp, it.x + off.x, it.y + off.y, it.w, it.h);
        }
        for (const s of d.strokes) {
          if (hidden.current.has(s.id)) continue;
          if (moving?.strokes.has(s.id)) {
            ctx.save();
            ctx.translate(drag!.x, drag!.y);
            drawStroke(ctx, s);
            ctx.restore();
          } else drawStroke(ctx, s);
        }
      }
      ctx.restore();
    }
    if (last === list.length - 1) drawAddTile(ctx, list.length * STRIDE);

    ensureVisibleDocs();
    const centre = (sizeRef.current.h / 2 - v.y) / v.s;
    const cur = clamp(Math.floor(centre / STRIDE), 0, list.length - 1);
    if (cur !== currentRef.current) {
      currentRef.current = cur;
      setCurrent(cur);
      window.history.replaceState(null, '', `/editor?id=${list[cur].id}`);
    }
  };

  const drawLive = () => {
    const canvas = liveRef.current;
    if (!canvas) return;
    const ctx = (liveCtxRef.current ??= canvas.getContext('2d', { desynchronized: true }));
    if (!ctx) return;
    applyView(ctx);
    const s = viewRef.current.s;
    const a = actionRef.current;
    if (a?.kind === 'draw') {
      ctx.save();
      ctx.translate(0, a.top);
      drawLiveStroke(ctx, a.stroke);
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
    const r = selectionRect(sel);
    if (sel && r) {
      const off = dragRef.current ?? { x: 0, y: 0 };
      const top = topOf(sel.pageId);
      ctx.fillStyle = 'rgba(59,130,246,0.06)';
      ctx.fillRect(r.x + off.x - 8, r.y + off.y + top - 8, r.w + 16, r.h + 16);
      ctx.strokeRect(r.x + off.x - 8, r.y + off.y + top - 8, r.w + 16, r.h + 16);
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
    scheduleDraw(false);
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
    const change = emptyChange();
    if (!orig) {
      if (text) change.itemsAfter = [{ ...ed, data: text }];
    } else if (!text) {
      change.itemsBefore = [orig];
    } else if (text !== orig.data || ed.h !== orig.h) {
      change.itemsBefore = [orig];
      change.itemsAfter = [{ ...ed, data: text }];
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
    const subs = unsubs.current;
    return () => subs.forEach((u) => u());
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
    canvas.addEventListener('touchstart', prevent, { passive: false });
    canvas.addEventListener('gesturestart', prevent);
    return () => {
      ro.disconnect();
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('touchstart', prevent);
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
    if (!t.length) gestureRef.current = null;
    else if (t.length === 1) {
      gestureRef.current = { v, a: { x: t[0].x, y: t[0].y } };
      panTrack.current = { t: performance.now(), vx: 0, vy: 0, last: { x: t[0].x, y: t[0].y } };
    } else gestureRef.current = { v, a: mid(t[0], t[1]), d: dist(t[0], t[1]) };
  };

  const moveGesture = () => {
    const g = gestureRef.current;
    const t = touches();
    if (!g || !t.length) return;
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
    hidden.current.clear();
    if (a?.kind === 'move') {
      dragRef.current = null;
      setDragOffset(null);
    }
    scheduleDraw(true);
  };

  const eraseAt = (a: Extract<Action, { kind: 'erase' }>, w: Pt) => {
    const hit = pageAtWorld(w);
    const d = hit && docs.current.get(hit.page.id);
    if (!hit || !d) return;
    let changed = false;
    for (const s of d.strokes) {
      if (a.removed.has(s.id) || !hitStroke(s, hit.local.x, hit.local.y, ERASER_R)) continue;
      a.removed.set(s.id, { doc: d, stroke: s });
      hidden.current.add(s.id);
      changed = true;
    }
    if (changed) scheduleDraw(true);
  };

  const startAction = (e: React.PointerEvent, w: Pt) => {
    const pid = e.pointerId;
    const hit = pageAtWorld(w);
    if (!hit) {
      if (inAddTile(w)) actionRef.current = { kind: 'tap', pid, start: w, at: w, target: 'add', top: 0 };
      return;
    }
    const { page, top, local: lp } = hit;
    switch (tool) {
      case 'pen':
      case 'highlighter': {
        const ink = settings[tool];
        actionRef.current = {
          kind: 'draw',
          pid,
          pageId: page.id,
          top,
          stroke: {
            id: uid(),
            pageId: page.id,
            z: nextZ(),
            tool,
            color: ink.color,
            width: ink.width,
            points: [[lp.x, lp.y, pressureOf(e)]],
            simulate: e.pointerType !== 'pen',
          },
        };
        break;
      }
      case 'eraser': {
        const a: Action = { kind: 'erase', pid, removed: new Map() };
        actionRef.current = a;
        eraseAt(a, w);
        break;
      }
      case 'lasso': {
        const sel = selRef.current;
        const r = sel?.pageId === page.id ? selectionRect(sel) : null;
        if (r && pointInRect(lp.x, lp.y, r, 12)) {
          actionRef.current = { kind: 'move', pid, start: w };
          dragRef.current = { x: 0, y: 0 };
        } else {
          setSelection(null);
          actionRef.current = { kind: 'lasso', pid, pageId: page.id, top, poly: [[lp.x, lp.y]] };
        }
        break;
      }
      case 'text':
        actionRef.current = { kind: 'tap', pid, start: w, at: w, target: 'text', pageId: page.id, top };
        break;
    }
    scheduleDraw(false);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch' && penDown.current) return; // palm rejection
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

    if (e.pointerType === 'touch') {
      const fingerCanAct = (settings.fingerDraw || tool === 'text') && touches().length === 1 && !actionRef.current;
      if (!fingerCanAct) {
        // A second finger turns a finger-stroke into pan/zoom.
        if (actionRef.current && pointers.current.get(actionRef.current.pid)?.type === 'touch') cancelAction();
        startGesture();
        return;
      }
    }
    if (e.pointerType === 'pen') penDown.current = true;
    if (actionRef.current) return; // one drawing pointer at a time
    startAction(e, toWorld(p));
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rec = pointers.current.get(e.pointerId);
    if (!rec) {
      // Hovering (Pencil hover or mouse): show where the ink will land.
      if (e.pointerType !== 'touch') {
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
    for (const ev of coalesced.length ? coalesced : [native]) {
      const w = toWorld(local(ev));
      if (a.kind === 'draw') a.stroke.points.push([w.x, w.y - a.top, pressureOf(ev)]);
      else if (a.kind === 'erase') eraseAt(a, w);
      else if (a.kind === 'lasso') a.poly.push([w.x, w.y - a.top]);
      else if (a.kind === 'move') dragRef.current = { x: w.x - a.start.x, y: w.y - a.start.y };
      else if (a.kind === 'tap') a.at = w;
    }
    if (a.kind === 'move') {
      if (selRef.current?.items.size) setDragOffset(dragRef.current);
      scheduleDraw(true);
    } else if (a.kind !== 'erase') scheduleDraw(false);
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
    const hit = [...d.items].reverse().find((it) => it.type === 'text' && pointInRect(lp.x, lp.y, it, 8));
    const item: Item = hit
      ? { ...hit }
      : {
          id: uid(),
          pageId,
          z: nextZ(),
          type: 'text',
          x: lp.x,
          y: lp.y - (TEXT_SIZE * TEXT_LINE) / 2,
          w: Math.max(200, Math.min(560, PAGE_W - lp.x - 24)),
          h: TEXT_SIZE * TEXT_LINE,
          data: '',
        };
    // Focus synchronously inside the user gesture so iPadOS shows the keyboard / Scribble.
    flushSync(() => setEditing(item));
    textareaRef.current?.focus();
  };

  const finishAction = (a: Action) => {
    switch (a.kind) {
      case 'draw': {
        const stroke = { ...a.stroke, points: a.stroke.points.slice() };
        const commit = (d: PageDoc) => applyHistory([{ doc: d, change: { ...emptyChange(), strokesAfter: [stroke] } }]);
        const d = docs.current.get(a.pageId);
        if (d) commit(d);
        else ensureDoc(a.pageId).then(commit);
        // Writing near the bottom of the last page adds the next page automatically.
        const list = pagesRef.current;
        const b = strokeBounds(stroke);
        if (list.at(-1)?.id === a.pageId && b.y + b.h > PAGE_H * 0.85) addNewPage(false);
        break;
      }
      case 'erase': {
        const byDoc = new Map<PageDoc, Stroke[]>();
        for (const { doc, stroke } of a.removed.values()) byDoc.set(doc, [...(byDoc.get(doc) ?? []), stroke]);
        hidden.current.clear();
        applyHistory([...byDoc].map(([doc, strokes]) => ({ doc, change: { ...emptyChange(), strokesBefore: strokes } })));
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
      case 'move': {
        const off = dragRef.current ?? { x: 0, y: 0 };
        dragRef.current = null;
        setDragOffset(null);
        const sel = selRef.current;
        const d = sel && docs.current.get(sel.pageId);
        if (sel && d && Math.abs(off.x) + Math.abs(off.y) > 0.5) {
          const sb = d.strokes.filter((s) => sel.strokes.has(s.id));
          const ib = d.items.filter((i) => sel.items.has(i.id));
          applyHistory([
            {
              doc: d,
              change: {
                strokesBefore: sb,
                strokesAfter: sb.map((s) => translateStroke(s, off.x, off.y)),
                itemsBefore: ib,
                itemsAfter: ib.map((i) => ({ ...i, x: i.x + off.x, y: i.y + off.y })),
              },
            },
          ]);
        }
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
    if (e.pointerType === 'pen') penDown.current = false;
    const a = actionRef.current;
    if (a && a.pid === e.pointerId) {
      actionRef.current = null;
      const cancelled = e.type === 'pointercancel' && a.kind !== 'draw' && a.kind !== 'erase';
      if (cancelled) {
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

  const duplicateSelection = () => {
    const sel = selRef.current;
    const d = sel && docs.current.get(sel.pageId);
    if (!sel || !d) return;
    const strokes = d.strokes
      .filter((s) => sel.strokes.has(s.id))
      .map((s) => ({ ...translateStroke(s, 24, 24), id: uid(), z: nextZ() }));
    const items = d.items
      .filter((i) => sel.items.has(i.id))
      .map((i) => ({ ...i, id: uid(), z: nextZ(), x: i.x + 24, y: i.y + 24 }));
    applyHistory([{ doc: d, change: { ...emptyChange(), strokesAfter: strokes, itemsAfter: items } }]);
    setSelection({ pageId: sel.pageId, strokes: new Set(strokes.map((s) => s.id)), items: new Set(items.map((i) => i.id)) });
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
    const top = currentRef.current * STRIDE;
    const item: Item = {
      id: uid(),
      pageId: page.id,
      z: nextZ(),
      type: 'image',
      x: clamp(c.x - w / 2, 0, PAGE_W - w),
      y: clamp(c.y - top - h / 2, 0, PAGE_H - h),
      w,
      h,
      data: asset.id,
    };
    applyHistory([{ doc: d, change: { ...emptyChange(), itemsAfter: [item] } }]);
    setToolState('lasso');
    setSelection({ pageId: page.id, strokes: new Set(), items: new Set([item.id]) });
  };

  // ---------- render ----------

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
  const isInk = tool === 'pen' || tool === 'highlighter';
  const ink = isInk ? settings[tool] : settings.pen;
  const widths = tool === 'highlighter' ? HL_WIDTHS : PEN_WIDTHS;
  const colors = tool === 'highlighter' ? HL_COLORS : PEN_COLORS;
  const textItems = list.flatMap((p, i) =>
    (docs.current.get(p.id)?.items ?? [])
      .filter((it) => it.type === 'text' && it.id !== editing?.id)
      .map((it) => ({ it, top: i * STRIDE })),
  );
  const editingTop = editing ? Math.max(0, list.findIndex((p) => p.id === editing.pageId)) * STRIDE : 0;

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
            className={`${iconBtn} ${settings.sidebar ? activeBtn : ''}`}
            title="Page thumbnails"
            onClick={() => setSettings({ sidebar: !settings.sidebar })}
          >
            <SidebarIcon />
          </button>
          <div className="min-w-0 ml-1 leading-tight">
            <div className="text-sm font-semibold truncate">{notebook?.title ?? ''}</div>
            <div className="text-xs text-slate-500">{list.length ? `Page ${current + 1} of ${list.length}` : ''}</div>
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

      <div className="flex flex-1 min-h-0">
        {settings.sidebar && !focus && (
          <aside className="w-36 shrink-0 overflow-y-auto border-r border-black/5 dark:border-white/10 bg-white/60 dark:bg-slate-900/60 p-3 space-y-3">
            {list.map((p, i) => (
              <button key={p.id} className="block w-full text-center" onClick={() => scrollToPage(i)}>
                <PageThumb
                  page={p}
                  scale={0.2}
                  className={`rounded-md shadow-sm transition ${i === current ? 'ring-2 ring-blue-500' : 'ring-1 ring-black/10'}`}
                />
                <span className={`text-xs ${i === current ? 'text-blue-600 font-semibold' : 'text-slate-500'}`}>{i + 1}</span>
              </button>
            ))}
            <button
              className="w-full aspect-[3/4] rounded-md border-2 border-dashed border-slate-300 dark:border-slate-600 grid place-items-center text-slate-400 hover:text-blue-500 hover:border-blue-400"
              title="Add page"
              onClick={() => addNewPage(true)}
            >
              <PlusIcon size={24} />
            </button>
          </aside>
        )}

        <div ref={wrapRef} className="relative flex-1 overflow-hidden">
          <canvas ref={baseRef} className="absolute inset-0" />
          <canvas
            ref={liveRef}
            className="absolute inset-0 touch-none"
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
          <div ref={overlayRef} className="absolute left-0 top-0 origin-top-left pointer-events-none" style={{ width: PAGE_W }}>
            {textItems.map(({ it, top }) => {
              const off = dragOffset && selection?.items.has(it.id) ? dragOffset : null;
              return (
                <div
                  key={it.id}
                  className="absolute whitespace-pre-wrap break-words text-gray-900"
                  style={{
                    left: it.x + (off?.x ?? 0),
                    top: top + it.y + (off?.y ?? 0),
                    width: it.w,
                    fontSize: TEXT_SIZE,
                    lineHeight: TEXT_LINE,
                  }}
                >
                  {it.data}
                </div>
              );
            })}
            {editing && (
              <textarea
                ref={textareaRef}
                value={editing.data}
                placeholder="Type, or write with Apple Pencil…"
                onChange={(e) =>
                  setEditing({ ...editing, data: e.target.value, h: Math.max(TEXT_SIZE * TEXT_LINE, e.target.scrollHeight) })
                }
                onBlur={commitEditing}
                className="absolute pointer-events-auto resize-none overflow-hidden bg-blue-50/60 outline-2 outline-blue-400 rounded-sm p-0 border-0 text-gray-900 select-text"
                style={{
                  left: editing.x,
                  top: editingTop + editing.y,
                  width: editing.w,
                  height: editing.h,
                  fontSize: TEXT_SIZE,
                  lineHeight: TEXT_LINE,
                  fontFamily: '-apple-system, system-ui, sans-serif',
                }}
              />
            )}
          </div>

          {/* Floating tool palette */}
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-1.5rem)]">
            <div className={`${panel} flex items-center gap-0.5 px-1.5 py-1 overflow-x-auto`}>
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

          {popover === 'more' && (
            <div className={`${panel} absolute right-3 top-3 z-30 w-72 p-3 space-y-1 text-sm`}>
              <div className="text-xs uppercase tracking-wide text-slate-500 px-2 pt-1 pb-2">Paper for this page</div>
              <div className="grid grid-cols-4 gap-1.5 px-1 pb-2">
                {TEMPLATES.map((t) => (
                  <button
                    key={t}
                    className={`rounded-lg py-2 capitalize text-xs ring-1 ring-black/10 dark:ring-white/15 ${currentPage?.template === t ? 'bg-blue-500/15 text-blue-600 ring-blue-500' : ''}`}
                    onClick={() => currentPage && db.pages.update(currentPage.id, { template: t, updatedAt: Date.now() })}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <MenuRow icon={<ImageIcon size={18} />} onClick={() => fileRef.current?.click()}>
                Insert image
              </MenuRow>
              <MenuRow icon={<FitIcon size={18} />} onClick={() => { fitWidth(); setPopover(null); }}>
                Fit page to width
              </MenuRow>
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
              <button className={iconBtn} title="Duplicate" onClick={duplicateSelection}>
                <CopyIcon />
              </button>
              <button className={`${iconBtn} text-red-600 dark:text-red-400`} title="Delete" onClick={deleteSelection}>
                <TrashIcon />
              </button>
            </div>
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
