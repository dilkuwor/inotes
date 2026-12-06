import { randomBytes } from 'node:crypto';
import { currentUser, unauthorized } from '@/server/auth';
import { sql } from '@/server/db';

/** The current share link for a notebook, if any. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return unauthorized();
  const notebookId = new URL(req.url).searchParams.get('notebookId') ?? '';
  const { rows } = await (await sql()).query<{ token: string }>('SELECT token FROM shares WHERE user_id = $1 AND notebook_id = $2', [user.id, notebookId]);
  return Response.json({ token: rows[0]?.token ?? null }, { headers: { 'Cache-Control': 'no-store' } });
}

/** Creates (or returns) a read-only link. */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return unauthorized();
  const { notebookId } = (await req.json()) as { notebookId?: string };
  if (!notebookId) return Response.json({ error: 'notebookId required' }, { status: 400 });
  const { rows } = await (await sql()).query<{ token: string }>(
    `INSERT INTO shares (token, user_id, notebook_id) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, notebook_id) DO UPDATE SET user_id = EXCLUDED.user_id
     RETURNING token`,
    [randomBytes(18).toString('base64url'), user.id, notebookId],
  );
  return Response.json({ token: rows[0].token });
}

/** Turns the link off. */
export async function DELETE(req: Request) {
  const user = await currentUser();
  if (!user) return unauthorized();
  const { notebookId } = (await req.json()) as { notebookId?: string };
  await (await sql()).query('DELETE FROM shares WHERE user_id = $1 AND notebook_id = $2', [user.id, notebookId ?? '']);
  return Response.json({ ok: true });
}
