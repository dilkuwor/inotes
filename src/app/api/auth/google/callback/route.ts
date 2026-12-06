import { cookies } from 'next/headers';
import { SESSION_COOKIE, createSession, isSecure, publicOrigin, upsertGoogleUser } from '@/server/auth';

const back = (origin: string, query: string) => Response.redirect(`${origin}/?${query}`, 302);

/** Google redirects here after the user picks an account. */
export async function GET(req: Request) {
  const origin = publicOrigin(req);
  const params = new URL(req.url).searchParams;
  const jar = await cookies();
  const expected = jar.get('inotes_oauth_state')?.value;
  jar.delete({ name: 'inotes_oauth_state', path: '/api/auth' });

  if (params.get('error')) return back(origin, 'signin=cancelled');
  const code = params.get('code');
  if (!code || !expected || params.get('state') !== expected) return back(origin, 'signin=failed');

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: `${origin}/api/auth/google/callback`,
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenRes.ok) throw new Error(`token exchange failed: ${tokenRes.status} ${await tokenRes.text()}`);
    const { access_token } = (await tokenRes.json()) as { access_token: string };

    const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${access_token}` },
    });
    if (!infoRes.ok) throw new Error(`userinfo failed: ${infoRes.status}`);
    const info = (await infoRes.json()) as { sub: string; email: string; email_verified: boolean; name?: string; picture?: string };
    if (!info.sub || !info.email || !info.email_verified) return back(origin, 'signin=failed');

    const user = await upsertGoogleUser(info);
    const { token, maxAge } = await createSession(user.id);
    jar.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: isSecure(origin), path: '/', maxAge });
    return back(origin, 'signin=ok');
  } catch (err) {
    console.error('iNotes: Google sign-in failed', err);
    return back(origin, 'signin=failed');
  }
}
