import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { sql } from './db';

const MODEL = 'claude-opus-5-5';
/** AI requests per user per day. */
export const DAILY_LIMIT = Number(process.env.AI_DAILY_LIMIT ?? 100);

let client: Anthropic | null = null;
const ai = () => (client ??= new Anthropic());

export const hasAI = () => !!process.env.ANTHROPIC_API_KEY;

/** Counts one call against today's limit. Returns false when the limit is reached. */
export async function takeQuota(userId: string, cost = 1) {
  const { rows } = await (await sql()).query<{ calls: number }>(
    `INSERT INTO ai_usage (user_id, day, calls) VALUES ($1, CURRENT_DATE, $2)
     ON CONFLICT (user_id, day) DO UPDATE SET calls = ai_usage.calls + $2
     RETURNING calls`,
    [userId, cost],
  );
  return rows[0].calls <= DAILY_LIMIT;
}

type Img = { data: string; mediaType: 'image/png' | 'image/jpeg' };

const imageBlocks = (images: Img[]): Anthropic.Beta.BetaContentBlockParam[] =>
  images.map((img) => ({ type: 'image', source: { type: 'base64', media_type: img.mediaType, data: img.data } }));

const SYSTEM =
  'You read pages from a handwritten note-taking app. Pages may mix handwriting, typed text boxes, drawings and imported PDF pages. ' +
  'Read handwriting carefully; when a word is truly illegible write [?]. Never invent content that is not on the page.';

async function run<T>(opts: { content: Anthropic.Beta.BetaContentBlockParam[]; schema: z.ZodType<T>; effort: 'low' | 'medium'; maxTokens?: number }) {
  const res = await ai().beta.messages.parse({
    model: MODEL,
    max_tokens: opts.maxTokens ?? 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    output_config: { effort: opts.effort, format: betaZodOutputFormat(opts.schema) },
    messages: [{ role: 'user', content: opts.content }],
  });
  if (res.stop_reason === 'refusal') throw new AIError('The AI declined to read this page.');
  if (res.stop_reason === 'max_tokens') throw new AIError('The answer was too long. Try fewer pages.');
  if (!res.parsed_output) throw new AIError('The AI response could not be read.');
  return res.parsed_output as T;
}

export class AIError extends Error {}

/** Handwriting (and any other text) on one page, in reading order. */
export async function transcribe(image: Img) {
  const out = await run({
    content: [
      ...imageBlocks([image]),
      { type: 'text', text: 'Transcribe all the text on this page in reading order. Keep line breaks between separate lines or list items. Describe drawings only as [drawing: short description]. If the page is empty, return an empty string.' },
    ],
    schema: z.object({ text: z.string() }),
    effort: 'low',
  });
  return out.text.trim();
}

/** A lassoed selection of ink, converted to typed text. */
export async function convertSelection(image: Img) {
  const out = await run({
    content: [
      ...imageBlocks([image]),
      { type: 'text', text: 'This image is a piece of handwriting. Convert it to plain typed text exactly as written (fix nothing but obvious letter shapes). Keep line breaks.' },
    ],
    schema: z.object({ text: z.string() }),
    effort: 'low',
  });
  return out.text.trim();
}

export async function summarize(images: Img[], title: string) {
  const out = await run({
    content: [
      ...imageBlocks(images),
      {
        type: 'text',
        text: `These are ${images.length} page(s) from the notebook “${title}”, in order. Write a clear summary for the author: a one-sentence overview, then the key points as short bullet lines starting with "- ". Use the notes' own wording for names and terms.`,
      },
    ],
    schema: z.object({ summary: z.string() }),
    effort: 'medium',
  });
  return out.summary.trim();
}

export async function flashcards(images: Img[], title: string, count: number) {
  const out = await run({
    content: [
      ...imageBlocks(images),
      {
        type: 'text',
        text: `These are pages from the notebook “${title}”. Make up to ${count} study flashcards that test the important facts, definitions and ideas in these notes. Each question must be answerable from the notes alone; keep answers short.`,
      },
    ],
    schema: z.object({ cards: z.array(z.object({ question: z.string(), answer: z.string() })) }),
    effort: 'medium',
  });
  return out.cards.slice(0, count);
}

export const errorMessage = (err: unknown) => {
  if (err instanceof AIError) return err.message;
  if (err instanceof Anthropic.RateLimitError) return 'The AI service is busy. Try again in a minute.';
  if (err instanceof Anthropic.AuthenticationError) return 'The AI service is not set up correctly on the server.';
  if (err instanceof Anthropic.BadRequestError) return 'The AI service could not read this request.';
  if (err instanceof Anthropic.APIError) return `The AI service failed (${err.status}).`;
  return 'The AI request failed.';
};
