/** Tables that sync between devices. Assets sync their metadata here; the image bytes go through /api/assets. */
export const SYNC_TABLES = ['notebooks', 'pages', 'strokes', 'items', 'assets', 'folders'] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

export interface SyncRecord {
  tbl: SyncTable;
  id: string;
  /** Time of the change on the device that made it (last writer wins). */
  t: number;
  deleted: boolean;
  data: Record<string, unknown> | null;
}

export interface PullResponse {
  records: (SyncRecord & { seq: number })[];
  cursor: number;
  more: boolean;
}
