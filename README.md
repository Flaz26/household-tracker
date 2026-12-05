# Household Tracker

Chores, shopping, bills and spending for the whole household. One HTML file, installable on Android as an app, works offline.

## How it works

- **Hosting:** GitHub Pages serves these static files. There are no secrets in this repository: the Supabase key in `index.html` is the *publishable* key, which is designed to be public.
- **Sign-in and sync:** [Supabase](https://supabase.com) (open source). Sign in with Google, an email code, or email and password.
- **Privacy:** every table has row-level security (`supabase-setup.sql`). A signed-in person can only read and change the household they belong to. People join a household only with an invite code from its owner. Email addresses stay in Supabase's protected auth schema and are never shown to other members.
- **Offline:** a service worker (`sw.js`) caches the app. Lists are kept on the phone and changes sync when the connection is back.
- **Scanning:** barcodes are decoded on the phone; product names come from Open Food Facts. Till slips are read on the phone with Tesseract.

## Files

| File | What it is |
|---|---|
| `index.html` | The whole app |
| `manifest.webmanifest`, `icon-*.png` | Lets Android install it as an app |
| `sw.js` | Offline support |
| `supabase-setup.sql` | Database tables and privacy rules, already applied to the project |

## Install on Android

Open the GitHub Pages address in Chrome, then tap **⋮ → Install app** (or **Add to Home screen**).
