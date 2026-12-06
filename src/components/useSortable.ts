'use client';

import { useEffect, useRef, useState } from 'react';

export interface DropTarget {
  /** Element under the finger that has `data-drop-id` (e.g. a folder tile). */
  dropId?: string;
  /** Insertion index in the list. */
  index: number;
}

interface Drag {
  id: string;
  pointerId: number;
  start: { x: number; y: number };
  active: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

/**
 * Long-press (touch / pen) or click-and-drag (mouse) to reorder items in a grid.
 * Items need `data-sort-id`; drop targets other than the list need `data-drop-id`.
 */
export function useSortable(ids: string[], opts: { enabled: boolean; onDrop: (id: string, target: DropTarget) => void }) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [overDrop, setOverDrop] = useState<string | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const live = useRef({ ids, opts, overIndex, overDrop });
  live.current = { ids, opts, overIndex, overDrop };

  const targetAt = (x: number, y: number): DropTarget => {
    const els = document.elementsFromPoint(x, y);
    const drop = els.map((e) => (e as HTMLElement).closest?.('[data-drop-id]') as HTMLElement | null).find(Boolean);
    const list = live.current.ids;
    const cells = [...document.querySelectorAll<HTMLElement>('[data-sort-id]')].filter((e) => list.includes(e.dataset.sortId!));
    // Nearest cell centre decides the slot; drop before or after it depending on the side.
    let best = { d: Infinity, index: list.length };
    for (const el of cells) {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const d = Math.hypot(x - cx, y - cy);
      if (d < best.d) {
        const i = list.indexOf(el.dataset.sortId!);
        best = { d, index: x > cx ? i + 1 : i };
      }
    }
    return { dropId: drop?.dataset.dropId, index: best.index };
  };

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.pointerId) return;
      if (!d.active) {
        const far = Math.hypot(e.clientX - d.start.x, e.clientY - d.start.y) > 8;
        if (far && e.pointerType === 'mouse') activate();
        else if (far) cancel(); // finger moved before the long press: it's a scroll
        return;
      }
      e.preventDefault();
      setPos({ x: e.clientX, y: e.clientY });
      const t = targetAt(e.clientX, e.clientY);
      setOverDrop(t.dropId ?? null);
      setOverIndex(t.dropId ? null : t.index);
    };
    const up = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.pointerId) return;
      if (d.active) {
        const t = targetAt(e.clientX, e.clientY);
        live.current.opts.onDrop(d.id, t);
        suppressClick.current = true;
        setTimeout(() => (suppressClick.current = false), 50);
      }
      cancel();
    };
    // While dragging with a finger, stop the page from scrolling.
    const touchmove = (e: TouchEvent) => drag.current?.active && e.preventDefault();
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('touchmove', touchmove, { passive: false });
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('touchmove', touchmove);
    };
  }, []);

  function activate() {
    const d = drag.current;
    if (!d) return;
    d.active = true;
    setDragId(d.id);
    setPos(d.start);
    navigator.vibrate?.(10);
  }

  function cancel() {
    if (drag.current?.timer) clearTimeout(drag.current.timer);
    drag.current = null;
    setDragId(null);
    setOverIndex(null);
    setOverDrop(null);
    setPos(null);
  }

  /** Spread onto each sortable item. */
  const itemProps = (id: string) => ({
    'data-sort-id': id,
    onPointerDown: (e: React.PointerEvent) => {
      if (!live.current.opts.enabled || e.button !== 0) return;
      drag.current = { id, pointerId: e.pointerId, start: { x: e.clientX, y: e.clientY }, active: false };
      if (e.pointerType !== 'mouse') drag.current.timer = setTimeout(activate, 350);
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (suppressClick.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    onContextMenu: (e: React.MouseEvent) => live.current.opts.enabled && e.preventDefault(),
    style: { WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' } as React.CSSProperties,
  });

  return { dragId, overIndex, overDrop, pos, itemProps };
}

/** Moves `id` to insertion `index` (as computed before removal). */
export function moveTo(ids: string[], id: string, index: number) {
  const from = ids.indexOf(id);
  const out = ids.filter((x) => x !== id);
  out.splice(from < index ? index - 1 : index, 0, id);
  return out;
}
