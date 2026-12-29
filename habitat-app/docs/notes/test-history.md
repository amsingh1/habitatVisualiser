# Test history

One entry per test run, newest first, so any claim can be checked later.
Rules:

- Write only what was really run, on which commit, and what was not tested.
- Take the browser name and version from the browser itself
  (`browser.browserType().name()`), not from memory.
- Say what was faked or tested only through the API.
- If code changed after a check, run the check again or say it is older.
- Never delete an entry; correct a mistake with a dated line.

## 2026-12-29, `feature/upload-draft`, commit "Keep unsaved upload forms as drafts in the browser"

Browser: Firefox 159 (Playwright) only. Server: `next dev`, local database, new
lists loaded. Cloudinary faked. Only the upload form and sign-out changed, so
search, map, export, community and permissions were not run again.

| Check | Result |
|---|---|
| Reload: all tested fields and 2 photos restored; hand-corrected date, GPS and place kept | pass |
| Text typed less than 1 s before leaving is kept; warnings on reload and links | pass |
| Untouched or emptied form leaves no draft; Discard; 31 days old draft dropped | pass |
| Removed photo stays removed; stored files keep name and size | pass |
| Ten photos of 8 MB stored, restored in 2 s | pass |
| One of two photos fails, reload, restore: only the failed one is sent again | pass |
| Draft gone after saving a new and an edited record | pass |
| Edit draft separate from the new form; "upload new" after "edit" is empty | pass |
| Other user on the same browser is not offered the draft | pass |
| Sign-out: refuse, offline (nothing deleted), accept (deleted) | pass |
| Login check fails while loading: typed text stored later | pass |
| Alliance, order-and-class fill, wrong name typed offline; slow answers (3 runs) | pass |
| No space for photos; no storage at all: form still works and says so (simulated) | pass |
| Alliance change question; dialog at phone width | pass |
| `pnpm run build` | pass |

Found and fixed during this run: a class typed offline could clear the alliance
typed with it, when both were checked at the same time.

Not tested: Chrome, Safari, real phones, a really full disk, a browser crash,
private windows, an order typed offline.

## 2026-12-29, `feature/refinement-customer-feedback`, code of commit "Restore login after a failed check"

Browser: Firefox 159 (Playwright) only. Chrome, Safari and real phones: not
tested. Server: `next dev`, local copy of the database, new lists loaded.
Cloudinary uploads were faked in the browser.

| Check | Result |
|---|---|
| Sign up (form), wrong password refused, sign in, sign out | pass |
| Login kept: tab return while offline | pass |
| Login restored: connection lost while a page loads, server error, signed out by another tab's failed check; typed text kept | pass |
| Real sign-out in another tab signs this one out | pass |
| Alliance fills order and class; other order asks first; Cancel, Escape, Enter, quick click on save, offline | pass |
| Order only and class only selected | pass (form only, not saved) |
| Species 1 and 2 from the list, wrong name blocked on save, old name on a record kept, species 3 free | pass |
| Save, edit, delete a record | pass |
| Photo date, GPS and place filled in (made-up photo) | pass |
| Vegetation search: 50 searches compared with the data; country, state, one combination, own records | pass |
| Month and year filters, sorting: 33 checks (API) | pass |
| Map markers match the search, popup, coordinates from the map | pass |
| Export: CSV of 17 records plus 1 test record (48 images = 48 rows), ZIP with 5 real photos (16-27 s), images only (API) | pass |
| Other users' records: change, delete, export refused (403); visitors refused (401) (API) | pass |
| Dark theme: text colours in fields | pass |
| Phone width 390 px, six pages: nothing wider than the screen | pass |
| Database lists identical to `reference-lists/` | pass |
| `pnpm run build`; `pnpm audit --prod --audit-level=high` (4 moderate) | pass |

Also run as a production build on a copy of the data **without** the new lists
(as on the live server until they are loaded): sign up (API), sign in, upload,
edit, search, map and pages work; the old vegetation list shows and species 1
and 2 accept any text.

Not tested: real Cloudinary upload, Google sign-in, email, photos from real
phones, the live server and its data.

Correction (same day): the first version of the regression note said these
tests ran in Chromium with Firefox as a second browser. That was wrong; both
were Firefox.
