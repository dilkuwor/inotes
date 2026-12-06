import Dexie, { type EntityTable } from 'dexie';

/** [x, y, pressure] in page coordinates. */
export type Point = [number, number, number];
export type InkTool = 'pen' | 'highlighter';
export type Template = 'blank' | 'lined' | 'grid' | 'dotted';

export interface Notebook {
  id: string;
  title: string;
  color: string;
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Page {
  id: string;
  notebookId: string;
  order: number;
  template: Template;
  /** Asset id of a background image (e.g. an imported PDF page). */
  backgroundId?: string;
  updatedAt: number;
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
}

export interface Asset {
  id: string;
  blob: Blob;
  width: number;
  height: number;
}

export class NotesDB extends Dexie {
  notebooks!: EntityTable<Notebook, 'id'>;
  pages!: EntityTable<Page, 'id'>;
  strokes!: EntityTable<Stroke, 'id'>;
  items!: EntityTable<Item, 'id'>;
  assets!: EntityTable<Asset, 'id'>;

  constructor(name = 'inotes') {
    super(name);
    this.version(1).stores({
      notebooks: 'id, updatedAt',
      pages: 'id, notebookId, updatedAt',
      strokes: 'id, pageId',
      items: 'id, pageId',
      assets: 'id',
    });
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
