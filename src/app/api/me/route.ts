import { currentUser } from '@/server/auth';

export async function GET() {
  const configured = !!process.env.DATABASE_URL && !!process.env.GOOGLE_CLIENT_ID;
  const user = configured ? await currentUser() : null;
  return Response.json({ configured, user, ai: !!process.env.ANTHROPIC_API_KEY }, { headers: { 'Cache-Control': 'no-store' } });
}
