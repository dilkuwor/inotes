import { currentUser, unauthorized } from '@/server/auth';
import { sql } from '@/server/db';

/** Recognised handwriting for all of the user's pages (for search on a new device). */
export async function GET() {
  const user = await currentUser();
  if (!user) return unauthorized();
  const { rows } = await (await sql()).query<{ page_id: string; text: string; updated_at: Date }>(
    'SELECT page_id, text, updated_at FROM page_text WHERE user_id = $1',
    [user.id],
  );
  return Response.json(
    { pages: rows.map((r) => ({ pageId: r.page_id, text: r.text, updatedAt: r.updated_at.getTime() })) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
