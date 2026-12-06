# iNotes — Roadmap / TODO

Live: https://inotes.bytetech.cloud · Every push to `main` redeploys via Dockyard.

## ✅ Done
- [x] v1: notebooks, pages, pen / highlighter / eraser / lasso / text / images, palm rejection,
      pan & pinch-zoom, undo/redo, paper templates, PDF import & export, PNG export, JSON backup,
      offline PWA, dark mode
- [x] Round 1 polish: continuous page scroll + thumbnail sidebar, auto-add page, floating toolbar
      with icons, ink popover with custom colors + favorite pens, finer nibs, hover cursor,
      scroll momentum, focus mode, keyboard shortcuts, notebook-wide undo, lasso duplicate,
      library covers with first-page preview, search + sort, redesigned notebook screen

- [x] Round 2 (all of the list below):
  - Safety net: backup reminder banner, "Add to Home Screen" tip on iPad, storage-persistence status in Settings
  - Accounts + cloud sync: Sign in with Google, Postgres + MinIO on Dockyard, local-first change log,
    last-writer-wins per record, tombstones, image/PDF asset upload, first-sign-in upload,
    sync status badge, sign out (+ optionally remove notes from this device), merge tests
  - Smart ink: hold-to-snap shapes, pixel eraser, lasso resize/rotate + cut/copy/paste,
    image crop, ruler, Cornell / daily / weekly / music paper, line spacing, landscape pages,
    infinite canvas notebooks, per-page bitmap cache
  - AI (Claude, key on the server): read handwriting for search, lasso → convert to text,
    summarize, flashcards, daily usage limit, consent prompt
  - Organization: nested folders, tags, drag-and-drop reordering, duplicate / move pages, 30-day trash
  - Read-only share links (`/share/<token>`)
- [x] Organization round: subjects sidebar (colored, nested, drag notebooks onto them, Favorites /
      Recent / Unfiled / Tags / Trash), library grouping by subject / tag / date, notebook sections
      (ring-binder tabs), bulk select for notebooks and pages

## Needs setup
- [ ] `dockyard env ANTHROPIC_API_KEY=…` then `dockyard redeploy` to switch on the AI features
      (optional: `AI_DAILY_LIMIT`, default 100 requests per user per day)
- [ ] Google sign-in is in "Testing" mode: only listed test users can sign in. Add users in
      Google Cloud → Google Auth Platform → Audience, or publish the app

## Later / ideas
- [ ] Audio recording synced to strokes (tap ink → replay)
- [ ] Real-time collaboration (today: sync every few seconds, last writer wins)
- [ ] Native iPad wrapper (Capacitor) for App Store + Pencil double-tap/squeeze
- [ ] Playwright end-to-end tests (iPad viewport, synthetic pen events)
