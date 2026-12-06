import { currentUser, unauthorized } from '@/server/auth';
import { sql } from '@/server/db';
import { DAILY_LIMIT, convertSelection, errorMessage, flashcards, hasAI, summarize, takeQuota, transcribe } from '@/server/ai';
import type { AIRequest } from '@/lib/aiTypes';

const MAX_IMAGES = 20;
const MAX_IMAGE_B64 = 6_000_000;

export async function POST(req: Request) {
  if (!hasAI()) return Response.json({ error: 'AI is not set up on this server.' }, { status: 503 });
  const user = await currentUser();
  if (!user) return unauthorized();

  const body = (await req.json()) as AIRequest;
  const images = (body.images ?? []).filter((i) => (i.mediaType === 'image/png' || i.mediaType === 'image/jpeg') && typeof i.data === 'string');
  if (!images.length || images.length > MAX_IMAGES || images.some((i) => i.data.length > MAX_IMAGE_B64)) {
    return Response.json({ error: 'Send between 1 and 20 page images.' }, { status: 400 });
  }
  if (!(await takeQuota(user.id))) {
    return Response.json({ error: `Daily AI limit reached (${DAILY_LIMIT} requests). It resets tomorrow.` }, { status: 429 });
  }

  try {
    switch (body.action) {
      case 'transcribe': {
        const text = await transcribe(images[0]);
        if (body.pageId) {
          await (await sql()).query(
            `INSERT INTO page_text (user_id, page_id, text) VALUES ($1, $2, $3)
             ON CONFLICT (user_id, page_id) DO UPDATE SET text = EXCLUDED.text, updated_at = now()`,
            [user.id, body.pageId, text],
          );
        }
        return Response.json({ text });
      }
      case 'convert':
        return Response.json({ text: await convertSelection(images[0]) });
      case 'summarize':
        return Response.json({ summary: await summarize(images, body.title ?? 'Untitled') });
      case 'flashcards':
        return Response.json({ cards: await flashcards(images, body.title ?? 'Untitled', Math.min(30, Math.max(3, body.count ?? 12))) });
      default:
        return Response.json({ error: 'Unknown action' }, { status: 400 });
    }
  } catch (err) {
    console.error('iNotes: AI request failed', err);
    return Response.json({ error: errorMessage(err) }, { status: 502 });
  }
}
