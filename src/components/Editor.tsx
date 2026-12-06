'use client';

import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, nextZ, uid, type Item, type Stroke, type Template } from '@/lib/db';
import { PageDoc, emptyChange } from '@/lib/pageDoc';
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
import { setSettings, useSettings } from '@/lib/settings';

type Tool = 'pen' | 'highlighter' | 'eraser' | 'lasso' | 'text';
type View = { x: number; y: number; s: number };
type Pt = { x: number; y: number };
type Selection = { strokes: Set<string>; items: Set<string> };
type Action =
  | { kind: 'draw'; pid: number; stroke: Stroke }
  | { kind: 'erase'; pid: number; removed: Map<string, Stroke> }
  | { kind: 'lasso'; pid: number; poly: number[][] }
  | { kind: 'move'; pid: number; start: Pt }
  | { kind: 'tap'; pid: number; start: Pt; at: Pt };
type Gesture = { v: View; a: Pt; d?: number };

const PEN_COLORS = ['#111827', '#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c'];
const HL_COLORS = ['#fde047', '#86efac', '#93c5fd', '#f9a8d4'];
const WIDTHS = [2, 4, 8];
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 6;
const ERASER_R = 12;
const TEMPLATES: Template[] = ['blank', 'lined', 'grid', 'dotted'];
const TOOLS: { id: Tool; label: string; icon: string }[] = [
  { id: 'pen', label: 'Pen', icon: '✒️' },
  { id: 'highlighter', label: 'Highlighter', icon: '🖍️' },
  { id: 'eraser', label: 'Eraser', icon: '🧽' },
  { id: 'lasso', label: 'Lasso select', icon: '➰' },
  { id: 'text', label: 'Text', icon: '🅃' },
];

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const pressureOf = (e: { pointerType: string; pressure: number }) =>
  e.pointerType === 'pen' ? Math.max(0.05, e.pressure || 0.5) : 0.5;

export default function Editor({ pageId }: { pageId: string }) {
  const router = useRouter();
  const settings = useSettings();
  const page = useLiveQuery(() => db.pages.get(pageId), [pageId]);
  const notebookId = page?.notebookId;
  const notebook = useLiveQuery(() => (notebookId ? db.notebooks.get(notebookId) : undefined), [notebookId]);
  const pages = useLiveQuery(() => (notebookId ? getPages(notebookId) : []), [notebookId]);

  const [doc, setDoc] = useState<PageDoc | null>(null);
  const [, setVersion] = useState(0);
  const [tool, setToolState] = useState<Tool>('pen');
  const [penColor, setPenColor] = useState(PEN_COLORS[0]);
  const [hlColor, setHlColor] = useState(HL_COLORS[0]);
  const [widthIdx, setWidthIdx] = useState(1);
  const [selection, setSelectionState] = useState<Selection | null>(null);
  const [dragOffset, setDragOffset] = useState<Pt | null>(null);
  const [editing, setEditingState] = useState<Item | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const wrapRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  const liveCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const docRef = useRef<PageDoc | null>(null);
  const viewRef = useRef<View>({ x: 0, y: 0, s: 1 });
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 });
  const fittedRef = useRef(false);
  const pointers = useRef(new Map<number, Pt & { type: string }>());
  const gestureRef = useRef<Gesture | null>(null);
  const actionRef = useRef<Action | null>(null);
  const penDown = useRef(false);
  const hidden = useRef(new Set<string>());
  const bitmaps = useRef(new Map<string, ImageBitmap>());
  const bgRef = useRef<ImageBitmap | null>(null);
  const templateRef = useRef<Template>('lined');
  const selRef = useRef<Selection | null>(null);
  const dragRef = useRef<Pt | null>(null);
  const editingRef = useRef<Item | null>(null);
  const raf = useRef({ id: 0, base: false });

  // ---------- drawing ----------

  const selectionRect = (sel: Selection | null): Rect | null => {
    const d = docRef.current;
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

  const drawBase = () => {
    const ctx = baseRef.current?.getContext('2d');
    if (!ctx) return;
    applyView(ctx);
    drawPaper(ctx, templateRef.current, bgRef.current);
    const d = docRef.current;
    const v = viewRef.current;
    if (overlayRef.current) overlayRef.current.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.s})`;
    if (!d) return;
    const sel = selRef.current;
    const drag = dragRef.current;
    for (const it of d.items) {
      if (it.type !== 'image') continue;
      const bmp = bitmaps.current.get(it.data);
      if (!bmp) continue;
      const off = drag && sel?.items.has(it.id) ? drag : { x: 0, y: 0 };
      ctx.drawImage(bmp, it.x + off.x, it.y + off.y, it.w, it.h);
    }
    for (const s of d.strokes) {
      if (hidden.current.has(s.id)) continue;
      if (drag && sel?.strokes.has(s.id)) {
        ctx.save();
        ctx.translate(drag.x, drag.y);
        drawStroke(ctx, s);
        ctx.restore();
      } else drawStroke(ctx, s);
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
    if (a?.kind === 'draw') drawLiveStroke(ctx, a.stroke);
    ctx.lineWidth = 1.5 / s;
    ctx.setLineDash([6 / s, 4 / s]);
    ctx.strokeStyle = '#3b82f6';
    if (a?.kind === 'lasso' && a.poly.length > 1) {
      ctx.beginPath();
      a.poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
    const r = selectionRect(selRef.current);
    if (r) {
      const off = dragRef.current ?? { x: 0, y: 0 };
      ctx.fillStyle = 'rgba(59,130,246,0.06)';
      ctx.fillRect(r.x + off.x - 6, r.y + off.y - 6, r.w + 12, r.h + 12);
      ctx.strokeRect(r.x + off.x - 6, r.y + off.y - 6, r.w + 12, r.h + 12);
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

  const setTool = (t: Tool) => {
    commitEditing();
    if (t !== 'lasso') setSelection(null);
    setToolState(t);
  };

  const commitEditing = () => {
    const ed = editingRef.current;
    const d = docRef.current;
    if (!ed || !d) return;
    setEditing(null);
    const orig = d.items.find((i) => i.id === ed.id);
    const text = ed.data.replace(/\s+$/, '');
    if (!orig) {
      if (text) d.apply({ ...emptyChange(), itemsAfter: [{ ...ed, data: text }] });
    } else if (!text) {
      d.apply({ ...emptyChange(), itemsBefore: [orig] });
    } else if (text !== orig.data || ed.h !== orig.h) {
      d.apply({ ...emptyChange(), itemsBefore: [orig], itemsAfter: [{ ...ed, data: text }] });
    }
  };

  const loadBitmaps = (d: PageDoc) => {
    for (const it of d.items) {
      if (it.type !== 'image' || bitmaps.current.has(it.data)) continue;
      db.assets.get(it.data).then(async (a) => {
        if (!a || bitmaps.current.has(it.data)) return;
        bitmaps.current.set(it.data, await createImageBitmap(a.blob));
        scheduleDraw(true);
      });
    }
  };

  // ---------- effects ----------

  useEffect(() => {
    let alive = true;
    docRef.current = null;
    setDoc(null);
    setSelection(null);
    setEditing(null);
    viewRef.current.y = 16;
    PageDoc.load(pageId).then((d) => alive && setDoc(d));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId]);

  useEffect(() => {
    if (!doc) return;
    docRef.current = doc;
    const onChange = () => {
      setVersion((v) => v + 1);
      loadBitmaps(doc);
      scheduleDraw(true);
    };
    onChange();
    return doc.subscribe(onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  useEffect(() => {
    templateRef.current = page?.template ?? 'lined';
    scheduleDraw(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.template]);

  useEffect(() => {
    let alive = true;
    bgRef.current = null;
    const id = page?.backgroundId;
    if (id)
      db.assets.get(id).then(async (a) => {
        if (!a || !alive) return;
        bgRef.current = await createImageBitmap(a.blob);
        scheduleDraw(true);
      });
    scheduleDraw(true);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.backgroundId]);

  const fitWidth = () => {
    const { w } = sizeRef.current;
    const s = clamp((w - 32) / PAGE_W, MIN_ZOOM, 2);
    viewRef.current = { s, x: (w - PAGE_W * s) / 2, y: 16 };
    scheduleDraw(true);
  };

  useEffect(() => {
    const wrap = wrapRef.current!;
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
      if (!fittedRef.current && w > 0) {
        fittedRef.current = true;
        fitWidth();
      }
      scheduleDraw(true);
    });
    ro.observe(wrap);

    const canvas = liveRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = viewRef.current;
      if (e.ctrlKey || e.metaKey) {
        const p = local(e);
        const s = clamp(v.s * Math.exp(-e.deltaY * 0.01), MIN_ZOOM, MAX_ZOOM);
        const px = (p.x - v.x) / v.s;
        const py = (p.y - v.y) / v.s;
        viewRef.current = { s, x: p.x - px * s, y: p.y - py * s };
      } else {
        v.x -= e.deltaX;
        v.y -= e.deltaY;
      }
      scheduleDraw(true);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    // Stop iOS from turning a long press / double tap into selection or zoom.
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
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editingRef.current) return;
      const d = docRef.current;
      if (!d) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setSelection(null);
        if (e.shiftKey) d.redo();
        else d.undo();
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && selRef.current) {
        deleteSelection();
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

  const toPage = (p: Pt): Pt => {
    const v = viewRef.current;
    return { x: (p.x - v.x) / v.s, y: (p.y - v.y) / v.s };
  };

  const touches = () => [...pointers.current.values()].filter((p) => p.type === 'touch');

  const startGesture = () => {
    const t = touches();
    const v = { ...viewRef.current };
    if (!t.length) gestureRef.current = null;
    else if (t.length === 1) gestureRef.current = { v, a: { x: t[0].x, y: t[0].y } };
    else gestureRef.current = { v, a: mid(t[0], t[1]), d: dist(t[0], t[1]) };
  };

  const moveGesture = () => {
    const g = gestureRef.current;
    const t = touches();
    if (!g || !t.length) return;
    if (g.d === undefined || t.length < 2) {
      viewRef.current = { s: g.v.s, x: g.v.x + t[0].x - g.a.x, y: g.v.y + t[0].y - g.a.y };
    } else {
      const m = mid(t[0], t[1]);
      const s = clamp((g.v.s * dist(t[0], t[1])) / g.d, MIN_ZOOM, MAX_ZOOM);
      const px = (g.a.x - g.v.x) / g.v.s;
      const py = (g.a.y - g.v.y) / g.v.s;
      viewRef.current = { s, x: m.x - px * s, y: m.y - py * s };
    }
    scheduleDraw(true);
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

  const eraseAt = (a: Extract<Action, { kind: 'erase' }>, p: Pt) => {
    const d = docRef.current!;
    let changed = false;
    for (const s of d.strokes) {
      if (a.removed.has(s.id) || !hitStroke(s, p.x, p.y, ERASER_R)) continue;
      a.removed.set(s.id, s);
      hidden.current.add(s.id);
      changed = true;
    }
    if (changed) scheduleDraw(true);
  };

  const startAction = (e: React.PointerEvent, p: Pt) => {
    const pid = e.pointerId;
    switch (tool) {
      case 'pen':
      case 'highlighter':
        actionRef.current = {
          kind: 'draw',
          pid,
          stroke: {
            id: uid(),
            pageId,
            z: nextZ(),
            tool,
            color: tool === 'pen' ? penColor : hlColor,
            width: WIDTHS[widthIdx],
            points: [[p.x, p.y, pressureOf(e)]],
            simulate: e.pointerType !== 'pen',
          },
        };
        break;
      case 'eraser': {
        const a: Action = { kind: 'erase', pid, removed: new Map() };
        actionRef.current = a;
        eraseAt(a, p);
        break;
      }
      case 'lasso': {
        const r = selectionRect(selRef.current);
        if (r && pointInRect(p.x, p.y, r, 12)) {
          actionRef.current = { kind: 'move', pid, start: p };
          dragRef.current = { x: 0, y: 0 };
        } else {
          setSelection(null);
          actionRef.current = { kind: 'lasso', pid, poly: [[p.x, p.y]] };
        }
        break;
      }
      case 'text':
        actionRef.current = { kind: 'tap', pid, start: p, at: p };
        break;
    }
    scheduleDraw(false);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!docRef.current) return;
    if (e.pointerType === 'touch' && penDown.current) return; // palm rejection
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    commitEditing();
    setMenuOpen(false);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Capture can fail (e.g. pointer already gone); drawing still works without it.
    }
    const p = local(e);
    pointers.current.set(e.pointerId, { ...p, type: e.pointerType });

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
    startAction(e, toPage(p));
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rec = pointers.current.get(e.pointerId);
    if (!rec) return;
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
      const p = toPage(local(ev));
      if (a.kind === 'draw') a.stroke.points.push([p.x, p.y, pressureOf(ev)]);
      else if (a.kind === 'erase') eraseAt(a, p);
      else if (a.kind === 'lasso') a.poly.push([p.x, p.y]);
      else if (a.kind === 'move') dragRef.current = { x: p.x - a.start.x, y: p.y - a.start.y };
      else if (a.kind === 'tap') a.at = p;
    }
    if (a.kind === 'move') {
      if (selRef.current?.items.size) setDragOffset(dragRef.current);
      scheduleDraw(true);
    } else if (a.kind !== 'erase') scheduleDraw(false);
  };

  const finishTap = (p: Pt) => {
    const d = docRef.current!;
    const hit = [...d.items].reverse().find((it) => it.type === 'text' && pointInRect(p.x, p.y, it, 8));
    const item: Item = hit
      ? { ...hit }
      : {
          id: uid(),
          pageId,
          z: nextZ(),
          type: 'text',
          x: p.x,
          y: p.y - (TEXT_SIZE * TEXT_LINE) / 2,
          w: Math.max(200, Math.min(520, PAGE_W - p.x - 24)),
          h: TEXT_SIZE * TEXT_LINE,
          data: '',
        };
    // Focus synchronously inside the user gesture so iPadOS shows the keyboard / Scribble.
    flushSync(() => setEditing(item));
    textareaRef.current?.focus();
  };

  const finishAction = (a: Action) => {
    const d = docRef.current!;
    switch (a.kind) {
      case 'draw':
        d.apply({ ...emptyChange(), strokesAfter: [{ ...a.stroke, points: a.stroke.points.slice() }] });
        break;
      case 'erase': {
        const removed = [...a.removed.values()];
        hidden.current.clear();
        d.apply({ ...emptyChange(), strokesBefore: removed });
        break;
      }
      case 'lasso': {
        if (a.poly.length < 3) break;
        const strokes = new Set(d.strokes.filter((s) => strokeInLasso(s, a.poly)).map((s) => s.id));
        const items = new Set(d.items.filter((i) => rectCenterInLasso(i, a.poly)).map((i) => i.id));
        setSelection(strokes.size || items.size ? { strokes, items } : null);
        break;
      }
      case 'move': {
        const off = dragRef.current ?? { x: 0, y: 0 };
        dragRef.current = null;
        setDragOffset(null);
        const sel = selRef.current;
        if (sel && Math.abs(off.x) + Math.abs(off.y) > 0.5) {
          const sb = d.strokes.filter((s) => sel.strokes.has(s.id));
          const ib = d.items.filter((i) => sel.items.has(i.id));
          d.apply({
            strokesBefore: sb,
            strokesAfter: sb.map((s) => translateStroke(s, off.x, off.y)),
            itemsBefore: ib,
            itemsAfter: ib.map((i) => ({ ...i, x: i.x + off.x, y: i.y + off.y })),
          });
        }
        break;
      }
      case 'tap':
        if (dist(a.start, a.at) < 10) finishTap(a.start);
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
    } else if (e.pointerType === 'touch') startGesture();
  };

  // ---------- commands ----------

  const deleteSelection = () => {
    const d = docRef.current;
    const sel = selRef.current;
    if (!d || !sel) return;
    d.apply({
      ...emptyChange(),
      strokesBefore: d.strokes.filter((s) => sel.strokes.has(s.id)),
      itemsBefore: d.items.filter((i) => sel.items.has(i.id)),
    });
    setSelection(null);
  };

  const recolorSelection = (color: string) => {
    const d = docRef.current;
    const sel = selRef.current;
    if (!d || !sel) return;
    const before = d.strokes.filter((s) => sel.strokes.has(s.id) && s.tool === 'pen');
    d.apply({ ...emptyChange(), strokesBefore: before, strokesAfter: before.map((s) => ({ ...s, color })) });
  };

  const undo = () => {
    commitEditing();
    setSelection(null);
    docRef.current?.undo();
  };
  const redo = () => {
    setSelection(null);
    docRef.current?.redo();
  };

  const insertImage = async (file: File) => {
    const d = docRef.current;
    if (!d) return;
    const asset = await addImageAsset(file);
    const w = Math.min(600, asset.width);
    const h = (w * asset.height) / asset.width;
    const { w: vw, h: vh } = sizeRef.current;
    const c = toPage({ x: vw / 2, y: vh / 2 });
    const item: Item = {
      id: uid(),
      pageId,
      z: nextZ(),
      type: 'image',
      x: clamp(c.x - w / 2, 0, PAGE_W - w),
      y: clamp(c.y - h / 2, 0, PAGE_H - h),
      w,
      h,
      data: asset.id,
    };
    d.apply({ ...emptyChange(), itemsAfter: [item] });
    setToolState('lasso');
    setSelection({ strokes: new Set(), items: new Set([item.id]) });
  };

  const goToPage = (id?: string) => {
    if (!id) return;
    commitEditing();
    router.replace(`/editor?id=${id}`);
  };

  const newPage = async () => {
    if (!notebookId) return;
    goToPage(await addPage(notebookId, page?.template ?? 'lined'));
  };

  // ---------- render ----------

  const idx = pages?.findIndex((p) => p.id === pageId) ?? -1;
  const textItems = doc?.items.filter((i) => i.type === 'text' && i.id !== editing?.id) ?? [];
  const btn =
    'h-10 min-w-10 px-2 rounded-lg flex items-center justify-center text-sm hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30';
  const active = 'bg-blue-500/15 ring-1 ring-blue-500';

  if (page === null) {
    return (
      <div className="p-8">
        Page not found. <Link className="text-blue-600 underline" href="/">Back to library</Link>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 flex flex-col no-select bg-slate-200 dark:bg-slate-900">
      {/* Toolbar */}
      <header className="flex items-center gap-1 px-2 py-1 bg-white/95 dark:bg-slate-800/95 border-b border-black/10 dark:border-white/10 overflow-x-auto pt-[max(0.25rem,env(safe-area-inset-top))]">
        <Link href={notebookId ? `/notebook?id=${notebookId}` : '/'} className={btn} title="Back">
          ‹
        </Link>
        <div className="text-sm font-medium truncate max-w-40 mr-2">
          {notebook?.title ?? ''}
          <div className="text-xs opacity-60">{idx >= 0 && pages ? `Page ${idx + 1} of ${pages.length}` : ''}</div>
        </div>

        <div className="flex items-center gap-1 mx-auto">
          {TOOLS.map((t) => (
            <button key={t.id} title={t.label} className={`${btn} ${tool === t.id ? active : ''}`} onClick={() => setTool(t.id)}>
              {t.icon}
            </button>
          ))}
          <span className="w-px h-6 bg-black/10 dark:bg-white/20 mx-1" />
          {(tool === 'highlighter' ? HL_COLORS : PEN_COLORS).map((c) => {
            const current = tool === 'highlighter' ? hlColor : penColor;
            return (
              <button
                key={c}
                title={c}
                className={`h-7 w-7 rounded-full border border-black/20 ${current === c ? 'ring-2 ring-offset-2 ring-blue-500 dark:ring-offset-slate-800' : ''}`}
                style={{ background: c }}
                onClick={() => {
                  if (tool === 'highlighter') setHlColor(c);
                  else {
                    setPenColor(c);
                    if (tool !== 'pen') setTool('pen');
                  }
                }}
              />
            );
          })}
          <span className="w-px h-6 bg-black/10 dark:bg-white/20 mx-1" />
          {WIDTHS.map((w, i) => (
            <button key={w} title={`Width ${w}`} className={`${btn} ${widthIdx === i ? active : ''}`} onClick={() => setWidthIdx(i)}>
              <span className="rounded-full bg-current" style={{ width: 4 + i * 4, height: 4 + i * 4 }} />
            </button>
          ))}
        </div>

        <button className={btn} title="Undo" disabled={!doc?.canUndo} onClick={undo}>
          ↶
        </button>
        <button className={btn} title="Redo" disabled={!doc?.canRedo} onClick={redo}>
          ↷
        </button>
        <span className="w-px h-6 bg-black/10 dark:bg-white/20 mx-1" />
        <button className={btn} title="Previous page" disabled={idx <= 0} onClick={() => goToPage(pages?.[idx - 1]?.id)}>
          ◀
        </button>
        <button className={btn} title="Next page" disabled={!pages || idx >= pages.length - 1} onClick={() => goToPage(pages?.[idx + 1]?.id)}>
          ▶
        </button>
        <button className={btn} title="Add page" onClick={newPage}>
          ＋
        </button>
        <button className={`${btn} ${menuOpen ? active : ''}`} title="More" onClick={() => setMenuOpen((o) => !o)}>
          ⋯
        </button>
      </header>

      {menuOpen && (
        <div className="absolute right-2 top-14 z-20 w-64 rounded-xl bg-white dark:bg-slate-800 shadow-xl border border-black/10 dark:border-white/10 p-3 space-y-3 text-sm">
          <div>
            <div className="text-xs uppercase opacity-60 mb-1">Paper</div>
            <div className="grid grid-cols-4 gap-1">
              {TEMPLATES.map((t) => (
                <button
                  key={t}
                  className={`rounded-md px-1 py-1.5 capitalize border border-black/10 dark:border-white/10 ${page?.template === t ? active : ''}`}
                  onClick={() => db.pages.update(pageId, { template: t, updatedAt: Date.now() })}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <label className="flex items-center justify-between">
            Draw with finger
            <input type="checkbox" checked={settings.fingerDraw} onChange={(e) => setSettings({ fingerDraw: e.target.checked })} />
          </label>
          <button className="block w-full text-left py-1" onClick={() => fileRef.current?.click()}>
            🖼️ Insert image
          </button>
          <button className="block w-full text-left py-1" onClick={() => { fitWidth(); setMenuOpen(false); }}>
            ↔︎ Fit page to width
          </button>
          <button
            className="block w-full text-left py-1"
            onClick={() => {
              setMenuOpen(false);
              exportPagePNG(pageId, `${notebook?.title ?? 'note'} p${idx + 1}`);
            }}
          >
            ⬇️ Export page as PNG
          </button>
        </div>
      )}

      {selection && (
        <div className="absolute left-1/2 -translate-x-1/2 top-16 z-10 flex items-center gap-1 rounded-full bg-white dark:bg-slate-800 shadow-lg border border-black/10 dark:border-white/10 px-2 py-1">
          {PEN_COLORS.map((c) => (
            <button key={c} className="h-6 w-6 rounded-full border border-black/20" style={{ background: c }} onClick={() => recolorSelection(c)} />
          ))}
          <button className={btn} onClick={deleteSelection}>
            🗑️ Delete
          </button>
        </div>
      )}

      {/* Canvas area */}
      <div ref={wrapRef} className="relative flex-1 overflow-hidden">
        <canvas ref={baseRef} className="absolute inset-0" />
        <canvas
          ref={liveRef}
          className="absolute inset-0 touch-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onContextMenu={(e) => e.preventDefault()}
        />
        <div
          ref={overlayRef}
          className="absolute left-0 top-0 origin-top-left pointer-events-none"
          style={{ width: PAGE_W, height: PAGE_H }}
        >
          {textItems.map((it) => {
            const off = dragOffset && selection?.items.has(it.id) ? dragOffset : null;
            return (
              <div
                key={it.id}
                className="absolute whitespace-pre-wrap break-words text-gray-900"
                style={{
                  left: it.x + (off?.x ?? 0),
                  top: it.y + (off?.y ?? 0),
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
              placeholder="Type or write with Pencil…"
              onChange={(e) =>
                setEditing({ ...editing, data: e.target.value, h: Math.max(TEXT_SIZE * TEXT_LINE, e.target.scrollHeight) })
              }
              onBlur={commitEditing}
              className="absolute pointer-events-auto resize-none overflow-hidden bg-yellow-50/70 outline-2 outline-blue-400 rounded-sm p-0 border-0 text-gray-900 select-text"
              style={{
                left: editing.x,
                top: editing.y,
                width: editing.w,
                height: editing.h,
                fontSize: TEXT_SIZE,
                lineHeight: TEXT_LINE,
                fontFamily: '-apple-system, system-ui, sans-serif',
              }}
            />
          )}
        </div>
        {!doc && <div className="absolute inset-0 grid place-items-center text-sm opacity-60">Loading…</div>}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          setMenuOpen(false);
          if (f) insertImage(f);
        }}
      />
    </div>
  );
}
