import { currentUser, unauthorized } from '@/server/auth';
import { withTx } from '@/server/db';
import { SYNC_TABLES, type SyncRecord } from '@/lib/syncTypes';

const MAX = 1000;

/** Store a batch of local changes. Each record only replaces the stored one if it is at least as new. */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return unauthorized();
  const body = (await req.json()) as { records?: SyncRecord[] };
  const records = body.records ?? [];
  if (!Array.isArray(records) || records.length > MAX) return Response.json({ error: 'Bad batch' }, { status: 400 });
  for (const r of records) {
    if (!SYNC_TABLES.includes(r.tbl) || typeof r.id !== 'string' || !r.id || typeof r.t !== 'number') {
      return Response.json({ error: 'Bad record' }, { status: 400 });
    }
  }
  await withTx(async (c) => {
    for (const r of records) {
      await c.query(
        `INSERT INTO records (user_id, tbl, id, data, t, deleted) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (user_id, tbl, id) DO UPDATE
           SET data = EXCLUDED.data, t = EXCLUDED.t, deleted = EXCLUDED.deleted, seq = nextval('records_seq')
           WHERE records.t <= EXCLUDED.t`,
        [user.id, r.tbl, r.id, r.deleted ? null : JSON.stringify(r.data), Math.round(r.t), !!r.deleted],
      );
    }
  });
  return Response.json({ ok: true, count: records.length });
}
