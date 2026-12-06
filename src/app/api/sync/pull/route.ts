import { currentUser, unauthorized } from '@/server/auth';
import { sql } from '@/server/db';
import type { PullResponse } from '@/lib/syncTypes';

const LIMIT = 500;

/** Everything that changed for this user after `cursor`, oldest first. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return unauthorized();
  const cursor = Number(new URL(req.url).searchParams.get('cursor') ?? 0) || 0;
  const { rows } = await (await sql()).query(
    `SELECT tbl, id, data, t, deleted, seq FROM records WHERE user_id = $1 AND seq > $2 ORDER BY seq LIMIT ${LIMIT + 1}`,
    [user.id, cursor],
  );
  const more = rows.length > LIMIT;
  const page = rows.slice(0, LIMIT).map((r) => ({ ...r, t: Number(r.t), seq: Number(r.seq) }));
  const body: PullResponse = { records: page, cursor: page.at(-1)?.seq ?? cursor, more };
  return Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
}
