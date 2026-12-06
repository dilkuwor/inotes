import { cookies } from 'next/headers';
import { SESSION_COOKIE, deleteSession } from '@/server/auth';

export async function POST() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await deleteSession(token).catch(() => {});
  jar.delete(SESSION_COOKIE);
  return Response.json({ ok: true });
}
