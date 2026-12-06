import 'server-only';
import { sql } from './db';

type Row = { tbl: string; id: string; data: Record<string, unknown> };

/** Everything needed to show a shared notebook, read from the owner's synced records. */
export async function loadShared(token: string) {
  const db = await sql();
  const share = (await db.query<{ user_id: string; notebook_id: string }>('SELECT user_id, notebook_id FROM shares WHERE token = $1', [token])).rows[0];
  if (!share) return null;
  const { user_id: userId, notebook_id: notebookId } = share;
  const nb = (
    await db.query<Row>(`SELECT tbl, id, data FROM records WHERE user_id = $1 AND tbl = 'notebooks' AND id = $2 AND NOT deleted`, [userId, notebookId])
  ).rows[0];
  if (!nb || nb.data.deletedAt) return null;
  const pages = (
    await db.query<Row>(
      `SELECT tbl, id, data FROM records WHERE user_id = $1 AND tbl = 'pages' AND NOT deleted AND data->>'notebookId' = $2`,
      [userId, notebookId],
    )
  ).rows
    .map((r) => r.data)
    .filter((p) => !p.deletedAt)
    .sort((a, b) => Number(a.order) - Number(b.order));
  const pageIds = pages.map((p) => String(p.id));
  const content = pageIds.length
    ? (
        await db.query<Row>(
          `SELECT tbl, id, data FROM records WHERE user_id = $1 AND tbl IN ('strokes', 'items') AND NOT deleted AND data->>'pageId' = ANY($2)`,
          [userId, pageIds],
        )
      ).rows
    : [];
  const strokes = content.filter((r) => r.tbl === 'strokes').map((r) => r.data);
  const items = content.filter((r) => r.tbl === 'items').map((r) => r.data);
  const assetIds = new Set<string>([
    ...pages.map((p) => p.backgroundId as string | undefined).filter((x): x is string => !!x),
    ...items.filter((i) => i.type === 'image').map((i) => String(i.data)),
  ]);
  return { userId, notebook: nb.data, pages, strokes, items, assetIds };
}
