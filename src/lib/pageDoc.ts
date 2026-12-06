import { db, type Item, type Stroke } from './db';
import { touchPage } from './repo';

/**
 * One undoable edit. Records listed in `*Before` are removed, records in `*After` are added
 * (same id in both = update). Undo is simply the same change with before/after swapped.
 */
export interface Change {
  strokesBefore: Stroke[];
  strokesAfter: Stroke[];
  itemsBefore: Item[];
  itemsAfter: Item[];
}

export const emptyChange = (): Change => ({ strokesBefore: [], strokesAfter: [], itemsBefore: [], itemsAfter: [] });

export const invert = (c: Change): Change => ({
  strokesBefore: c.strokesAfter,
  strokesAfter: c.strokesBefore,
  itemsBefore: c.itemsAfter,
  itemsAfter: c.itemsBefore,
});

const isEmpty = (c: Change) =>
  !c.strokesBefore.length && !c.strokesAfter.length && !c.itemsBefore.length && !c.itemsAfter.length;

const byZ = (a: { z: number }, b: { z: number }) => a.z - b.z;

/** In-memory model of one page with undo/redo, written through to IndexedDB. */
export class PageDoc {
  strokes: Stroke[] = [];
  items: Item[] = [];
  /** Bumped on every change (used to invalidate render caches). */
  version = 0;
  /** Resolves once all pending writes have reached IndexedDB. */
  saving: Promise<void> = Promise.resolve();
  private undoStack: Change[] = [];
  private redoStack: Change[] = [];
  private listeners = new Set<() => void>();

  constructor(readonly pageId: string) {}

  static async load(pageId: string) {
    const doc = new PageDoc(pageId);
    doc.strokes = (await db.strokes.where('pageId').equals(pageId).toArray()).sort(byZ);
    doc.items = (await db.items.where('pageId').equals(pageId).toArray()).sort(byZ);
    return doc;
  }

  /** Re-reads the page after another device changed it. Pending local writes finish first. */
  async reload() {
    await this.saving;
    this.strokes = (await db.strokes.where('pageId').equals(this.pageId).toArray()).sort(byZ);
    this.items = (await db.items.where('pageId').equals(this.pageId).toArray()).sort(byZ);
    this.emit();
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }

  get canRedo() {
    return this.redoStack.length > 0;
  }

  apply(change: Change) {
    if (isEmpty(change)) return;
    this.exec(change);
    this.undoStack.push(change);
    this.redoStack = [];
    this.emit();
  }

  undo() {
    const c = this.undoStack.pop();
    if (!c) return;
    this.exec(invert(c));
    this.redoStack.push(c);
    this.emit();
  }

  redo() {
    const c = this.redoStack.pop();
    if (!c) return;
    this.exec(c);
    this.undoStack.push(c);
    this.emit();
  }

  /** Apply a change without recording it (used by the notebook-wide History). */
  commit(change: Change) {
    this.exec(change);
    this.emit();
  }

  private exec(c: Change) {
    const strokesOut = new Set(c.strokesBefore.map((s) => s.id));
    const itemsOut = new Set(c.itemsBefore.map((i) => i.id));
    this.strokes = this.strokes.filter((s) => !strokesOut.has(s.id)).concat(c.strokesAfter).sort(byZ);
    this.items = this.items.filter((i) => !itemsOut.has(i.id)).concat(c.itemsAfter).sort(byZ);

    this.saving = this.saving
      .then(() =>
        db.transaction('rw', [db.strokes, db.items, db.pages, db.notebooks], async () => {
          await db.strokes.bulkDelete([...strokesOut]);
          await db.strokes.bulkPut(c.strokesAfter);
          await db.items.bulkDelete([...itemsOut]);
          await db.items.bulkPut(c.itemsAfter);
          await touchPage(this.pageId);
        }),
      )
      .catch((err) => console.error('iNotes: failed to save page', err));
  }

  private emit() {
    this.version++;
    this.listeners.forEach((fn) => fn());
  }
}

/** One undo step; may touch several pages (e.g. an eraser swipe across two pages). */
export type HistoryEntry = { doc: PageDoc; change: Change }[];

/** Undo/redo across all pages of a notebook. */
export class History {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];

  get canUndo() {
    return this.undoStack.length > 0;
  }

  get canRedo() {
    return this.redoStack.length > 0;
  }

  apply(entry: HistoryEntry) {
    const e = entry.filter((x) => !isEmpty(x.change));
    if (!e.length) return;
    e.forEach((x) => x.doc.commit(x.change));
    this.undoStack.push(e);
    this.redoStack = [];
  }

  undo() {
    const e = this.undoStack.pop();
    if (!e) return;
    [...e].reverse().forEach((x) => x.doc.commit(invert(x.change)));
    this.redoStack.push(e);
  }

  redo() {
    const e = this.redoStack.pop();
    if (!e) return;
    e.forEach((x) => x.doc.commit(x.change));
    this.undoStack.push(e);
  }
}
