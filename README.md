# TALLY Workbook

A standalone phone app that holds step-by-step instruction kits as cards.

The build brief is the source of truth for decisions, screens and steps.

## Stack

Same stack as TALLY Logbook: Vite 5, React 18, plain JavaScript and CSS,
vite-plugin-pwa, Supabase client version 2, Vercel hosting.

No other packages are added without Fitz's okay.

## Settings

Two public values, kept in `.env.production`:

- `VITE_SUPABASE_URL` : the address of the database Workbook shares with Pantry+, Clean Home and disc golf
- `VITE_SUPABASE_ANON_KEY` : that database's public key

Both ship inside the app, so they are public by design. A value set in
Vercel under the same name wins over this file. No secret key ever goes
in this repo.

## Rules that bind this repo

- TALLY Logbook stands alone. Nothing here reads or writes the Logbook database.
- Workbook's tables are named `workbook_` and each one is locked to the account that owns the row.
- Every button, label and message exists in English and German (`src/lib/strings.js`).
- Colours are the exact TALLY palette values in `src/index.css`.
- One small branch per build step. Fitz alone merges and deletes branches.
