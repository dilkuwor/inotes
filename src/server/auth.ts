import 'server-only';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { sql } from './db';

export const SESSION_COOKIE = 'inotes_session';
const SESSION_DAYS = 90;

export interface User {
  id: string;
  email: string;
  name: string;
  picture: string;
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** The site's public origin, used for OAuth redirect URIs. */
export function publicOrigin(req: Request) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '');
  const url = new URL(req.url);
  const proto = req.headers.get('x-forwarded-proto') ?? url.protocol.replace(':', '');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? url.host;
  return `${proto}://${host}`;
}

export const isSecure = (origin: string) => origin.startsWith('https://');

export async function upsertGoogleUser(p: { sub: string; email: string; name?: string; picture?: string }) {
  const db = await sql();
  const { rows } = await db.query<User>(
    `INSERT INTO users (id, google_sub, email, name, picture) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (google_sub) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name, picture = EXCLUDED.picture
     RETURNING id, email, name, picture`,
    [randomUUID(), p.sub, p.email, p.name ?? '', p.picture ?? ''],
  );
  return rows[0];
}

export async function createSession(userId: string) {
  const token = randomBytes(32).toString('base64url');
  const db = await sql();
  await db.query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '${SESSION_DAYS} days')`, [
    hash(token),
    userId,
  ]);
  await db.query('DELETE FROM sessions WHERE expires_at < now()');
  return { token, maxAge: SESSION_DAYS * 86400 };
}

export async function deleteSession(token: string) {
  await (await sql()).query('DELETE FROM sessions WHERE token_hash = $1', [hash(token)]);
}

/** The signed-in user for this request, or null. */
export async function currentUser(): Promise<User | null> {
  if (!process.env.DATABASE_URL) return null;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const { rows } = await (await sql()).query<User>(
    `SELECT u.id, u.email, u.name, u.picture FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hash(token)],
  );
  return rows[0] ?? null;
}

export const unauthorized = () => Response.json({ error: 'Not signed in' }, { status: 401 });
