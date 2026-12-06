import { randomBytes } from 'node:crypto';
import { isSecure, publicOrigin } from '@/server/auth';

/** Starts "Sign in with Google": redirects to Google's consent screen. */
export async function GET(req: Request) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId || !process.env.DATABASE_URL) {
    return new Response('Sign-in is not configured on this server.', { status: 503 });
  }
  const origin = publicOrigin(req);
  const state = randomBytes(16).toString('base64url');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${origin}/api/auth/google/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  }).toString();
  const res = Response.redirect(url.toString(), 302);
  const headers = new Headers(res.headers);
  headers.append(
    'Set-Cookie',
    `inotes_oauth_state=${state}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=600${isSecure(origin) ? '; Secure' : ''}`,
  );
  return new Response(null, { status: 302, headers });
}
