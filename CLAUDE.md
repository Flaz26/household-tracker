# Household Tracker – notes for Claude

A household app (chores, shopping, meals and recipes, bills, spending, utilities) for South African families.
Live at https://flaz26.github.io/household-tracker/ (GitHub Pages from `main`). Backend: Supabase project `wuekbkytscoytpktezwz`.

## Files
- `index.html` – the whole app (HTML, CSS and JS in one file). `APPV` near the top of the main script is the version.
- `sw.js` – service worker: offline cache (`CACHE = 'household-vNN'`), push notifications, and it serves the manifest
  with the icon for the current main colour (the page always links `manifest-lime.webmanifest`).
- `version.txt` – the live version; the app offers a refresh when it differs.
- `CHANGELOG.md` – what's new per version, written for the household, not developers.
- `lang/{af,pt,fr,zu,xh}.json` – translations (exact English text → translation; `{0}` placeholders; headings like
  `Your <b>Household</b>` are one key). Any new on-screen English text needs a key in all five files.
- `icons/` + `manifest-*.webmanifest` – home-screen icons in 42 colours.
- `supabase/functions/` – edge functions `read-slip`, `recipe-ai` (Gemini; key in Supabase secret `GEMINI_API_KEY`), `notify`.

## Rules from the owner
- Versioning: major X.0.0 = big features/redesigns; minor X.Y.0 = smaller features; patch X.Y.Z = fixes.
- Every release: bump `APPV`, `version.txt` and the `sw.js` cache name; add a CHANGELOG entry; push `main`;
  then push the same commit as branch `backup/vX.Y.Z` (so every version can be rolled back).
- Never put a service/secret key in the app. Keys go in Supabase secrets.
- Don't send private household data to outside services while testing.
- Keep text short, friendly and plain; it is translated into five languages.

## Testing
Open `index.html` with Playwright from `file://` (local mode keeps data in localStorage key `ht-data`; seed it with an
init script). Check a narrow phone (360 px) and a long language (isiZulu) for text that overflows.
