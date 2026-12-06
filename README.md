# iNotes

Handwritten note-taking web app built for iPad + Apple Pencil. Installable (PWA), works offline,
notes stay on your device (IndexedDB).

## Features
- Notebooks → pages, favorites, recent, cover colors, search (titles + typed text)
- Pencil ink with pressure (perfect-freehand), highlighter, stroke eraser, lasso (move / recolor / delete)
- Palm rejection: Pencil draws, fingers pan & pinch-zoom (optional "draw with finger")
- Text boxes (type or write with Scribble), images, paper templates (blank / lined / grid / dotted)
- Undo / redo (⌘Z / ⇧⌘Z), PDF import & annotate, export page PNG / notebook PDF, JSON backup & restore
- Light / dark / system theme

## Setup
```bash
npm install next react react-dom dexie dexie-react-hooks perfect-freehand pdfjs-dist pdf-lib
npm install -D typescript @types/react @types/react-dom @types/node tailwindcss @tailwindcss/postcss postcss vitest fake-indexeddb
npm run dev          # http://localhost:3000 (also on your LAN IP)
npm test             # unit tests
npm run build && npm start
```

## Testing on iPad
1. Mac and iPad on the same Wi-Fi. Run `npm run dev:https` (service worker + "Add to Home Screen"
   offline mode need HTTPS) and open `https://<your-mac-ip>:3000` in Safari on the iPad.
2. Draw with Pencil while resting your palm; pan / pinch with fingers.
3. Share → **Add to Home Screen** to use it full-screen like an app.

For real use, deploy to any HTTPS host (Vercel, Netlify, your own server).

## Code map
- `src/lib/db.ts` — Dexie schema (notebooks, pages, strokes, items, assets)
- `src/lib/pageDoc.ts` — in-memory page model with undo/redo, written through to IndexedDB
- `src/lib/ink.ts` — stroke rendering, paper templates, hit testing
- `src/lib/files.ts` — page rendering, PNG/PDF export, PDF import, backup
- `src/components/Editor.tsx` — canvas editor: pointer handling, tools, pan/zoom
- `public/sw.js` — offline cache for the app shell
