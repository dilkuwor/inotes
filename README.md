# iNotes

Handwritten note-taking web app built for iPad + Apple Pencil. Installable (PWA), works offline.
Notes live on the device (IndexedDB) and, once you sign in with Google, sync through the server.

## Features
- Notebooks → pages, favorites, recent, cover colors, search (titles + typed text)
- Pencil ink with pressure (perfect-freehand), highlighter, stroke eraser, lasso (move / recolor / delete)
- Palm rejection: Pencil draws, fingers pan & pinch-zoom (optional "draw with finger")
- Text boxes (type or write with Scribble), images, paper templates (blank / lined / grid / dotted)
- Undo / redo (⌘Z / ⇧⌘Z), PDF import & annotate, export page PNG / notebook PDF, JSON backup & restore
- Light / dark / system theme
- Sign in with Google → cloud sync between devices (local-first, last writer wins per record)
- Hold at the end of a stroke to snap to a shape; pixel or stroke eraser; ruler
- Lasso resize / rotate, cut / copy / paste between pages; image crop
- Cornell / planner / music paper, line spacing, landscape pages, infinite canvas notebooks
- Subjects sidebar (colored, nested), group the library by subject / tag / date, sections inside a notebook
- Tags, drag to reorder or file, bulk select, duplicate / move pages, 30-day trash, read-only share links
- AI with Claude (server key): handwriting search, convert ink to text, summaries, flashcards

## Setup
```bash
npm install next react react-dom dexie dexie-react-hooks perfect-freehand pdfjs-dist pdf-lib
npm install -D typescript @types/react @types/react-dom @types/node tailwindcss @tailwindcss/postcss postcss vitest fake-indexeddb
npm run dev          # http://localhost:3000 (also on your LAN IP)
npm test             # unit tests
npm run build && npm start
```

### Server settings (environment)
Without these the app still works, fully offline and signed out.
- `DATABASE_URL` — Postgres (tables are created on first use)
- `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_REGION`, `S3_BUCKET` (default `inotes-assets`) — images and PDF pages
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` — OAuth web client; redirect URI `<PUBLIC_URL>/api/auth/google/callback`
- `PUBLIC_URL` — the site's address, e.g. `https://inotes.bytetech.cloud`
- `ANTHROPIC_API_KEY` (optional) — turns on AI features; `AI_DAILY_LIMIT` (default 100 per user per day)

On Dockyard these come from the `postgres-shared` and `minio` add-ons and `dockyard env`.

## Testing on iPad
1. Mac and iPad on the same Wi-Fi. Run `npm run dev:https` (service worker + "Add to Home Screen"
   offline mode need HTTPS) and open `https://<your-mac-ip>:3000` in Safari on the iPad.
2. Draw with Pencil while resting your palm; pan / pinch with fingers.
3. Share → **Add to Home Screen** to use it full-screen like an app.

For real use, deploy to any HTTPS host (Vercel, Netlify, your own server).

## Code map
- `src/lib/db.ts` — Dexie schema + change tracking for sync
- `src/lib/sync.ts` — push / pull sync engine, account state
- `src/lib/shapes.ts` — shape recognition
- `src/lib/sections.ts`, `src/lib/grouping.ts` — notebook sections, library grouping
- `src/lib/ai.ts`, `src/server/ai.ts` — AI features (client / Claude API on the server)
- `src/server/` — Postgres, sessions, S3 storage; `src/app/api/` — route handlers
- `src/lib/pageDoc.ts` — in-memory page model with undo/redo, written through to IndexedDB
- `src/lib/ink.ts` — stroke rendering, paper templates, hit testing
- `src/lib/files.ts` — page rendering, PNG/PDF export, PDF import, backup
- `src/components/Editor.tsx` — canvas editor: pointer handling, tools, pan/zoom
- `public/sw.js` — offline cache for the app shell
