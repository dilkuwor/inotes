import Dexie, { type DBCore, type DBCoreMutateRequest, type DBCoreTransaction, type EntityTable } from 'dexie';
import { SYNC_TABLES } from './syncTypes';

/** [x, y, pressure] in page coordinates. */
export type Point = [number, number, number];
export type InkTool = 'pen' | 'highlighter';
export type Template = 'blank' | 'lined' | 'grid' | 'dotted' | 'cornell' | 'daily' | 'weekly' | 'music';

export interface Folder {
  id: string;
  name: string;
  /** Parent folder; undefined at the top level. */
  parentId?: string;
  /** Subject color (shown as a dot in the sidebar and on covers). */
  color?: string;
  /** Manual position among its siblings. */
  order?: number;
  createdAt: number;
  updatedAt: number;
}

export interface Notebook {
  id: string;
  title: string;
  color: string;
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
  folderId?: string;
  tags?: string[];
  /** Manual position in the library (drag to reorder). */
  order?: number;
  /** Set when moved to the trash. */
  deletedAt?: number;
  /** 'canvas' notebooks are one page that grows as you write. */
  kind?: 'pages' | 'canvas';
  /** Picture on the cover chosen by the user (a Glyph from lib/glyphs); picked automatically when unset. */
  icon?: string;
}

export interface Page {
  id: string;
  notebookId: string;
  order: number;
  template: Template;
  /** Line / grid spacing in page units (default 40). */
  lineGap?: number;
  /** Page width in page units (landscape pages are wider than the default 1024). */
  width?: number;
  /** Page height in page units (canvas pages grow as you write). */
  height?: number;
  /** Asset id of a background image (e.g. an imported PDF page). */
  backgroundId?: string;
  tags?: string[];
  /** Set on the page that starts a section; the section runs until the next marked page. */
  section?: SectionMark;
  deletedAt?: number;
  updatedAt: number;
}

export interface SectionMark {
  name: string;
  color: string;
}

export interface Stroke {
  id: string;
  pageId: string;
  /** Stacking order. */
  z: number;
  tool: InkTool;
  color: string;
  width: number;
  points: Point[];
  /** True when drawn without real pressure (finger / mouse). */
  simulate?: boolean;
}

export interface Item {
  id: string;
  pageId: string;
  z: number;
  type: 'text' | 'image';
  x: number;
  y: number;
  w: number;
  h: number;
  /** Text content, or the asset id for images. */
  data: string;
  /** Image crop in source-image fractions (0..1). */
  crop?: { x: number; y: number; w: number; h: number };
  /** Rotation in radians around the item's centre. */
  rot?: number;
  /** Text line height in page units, matching the page ruling it was typed on. Older text boxes have none. */
  lh?: number;
}

export interface Asset {
  id: string;
  /** Missing while a synced asset's bytes are still downloading. */
  blob?: Blob;
  width: number;
  height: number;
  type?: string;
}

/** A local change that has not reached the server yet. */
export interface Change {
  key: string;
  tbl: string;
  id: string;
  t: number;
}

/** Handwriting recognised by AI, kept for search. */
export interface PageText {
  pageId: string;
  text: string;
  updatedAt: number;
}

const SYNCED = new Set<string>(SYNC_TABLES);

/**
 * Marks a transaction as applying changes that came from the server, so they are not
 * recorded as local changes and pushed back.
 */
export function markRemote(trans: unknown) {
  (trans as { __remote?: boolean }).__remote = true;
}

/** Records every write to a synced table in the `changes` table, in the same transaction. */
function changeTracker(down: DBCore): Partial<DBCore> {
  return {
    ...down,
    transaction(stores, mode, options) {
      const needs = mode === 'readwrite' && stores.some((s) => SYNCED.has(s)) && !stores.includes('changes');
      return down.transaction(needs ? [...stores, 'changes'] : stores, mode, options);
    },
    table(name) {
      const table = down.table(name);
      if (!SYNCED.has(name)) return table;
      return {
        ...table,
        async mutate(req: DBCoreMutateRequest) {
          const trans = req.trans as DBCoreTransaction & { __remote?: boolean };
          let keys: unknown[] | undefined;
          if (req.type === 'deleteRange') {
            const res = await table.query({ trans: req.trans, values: false, query: { index: table.schema.primaryKey, range: req.range } });
            keys = res.result;
          } else if (req.type === 'delete') keys = req.keys;
          const res = await table.mutate(req);
          if (trans.__remote) return res;
          if (req.type === 'add' || req.type === 'put') keys = res.results ?? req.keys;
          if (keys?.length) {
            const t = Date.now();
            const changes = down.table('changes');
            await changes.mutate({
              type: 'put',
              trans: req.trans,
              values: keys.map((id) => ({ key: `${name}/${id}`, tbl: name, id, t })),
            });
          }
          return res;
        },
      };
    },
  };
}

export class NotesDB extends Dexie {
  notebooks!: EntityTable<Notebook, 'id'>;
  pages!: EntityTable<Page, 'id'>;
  strokes!: EntityTable<Stroke, 'id'>;
  items!: EntityTable<Item, 'id'>;
  assets!: EntityTable<Asset, 'id'>;
  folders!: EntityTable<Folder, 'id'>;
  changes!: EntityTable<Change, 'key'>;
  pageText!: EntityTable<PageText, 'pageId'>;

  constructor(name = 'inotes') {
    super(name);
    this.version(1).stores({
      notebooks: 'id, updatedAt',
      pages: 'id, notebookId, updatedAt',
      strokes: 'id, pageId',
      items: 'id, pageId',
      assets: 'id',
    });
    this.version(2).stores({
      notebooks: 'id, updatedAt, folderId',
      folders: 'id, parentId',
      changes: '&key',
      pageText: 'pageId',
    });
    this.use({ stack: 'dbcore', name: 'changeTracker', create: changeTracker });
  }
}

export const db = new NotesDB();

/** Works outside secure contexts too (crypto.randomUUID needs HTTPS). */
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

let lastZ = 0;
export const nextZ = () => {
  const now = Date.now();
  lastZ = now > lastZ ? now : lastZ + 1;
  return lastZ;
};
