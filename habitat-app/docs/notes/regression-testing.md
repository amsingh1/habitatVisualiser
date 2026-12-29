# Regression testing

Regression testing = checking, before a release, that everything that worked
before still works, not only the new change. Decision (owner, 29 Dec 2026):
build an automated setup for this later. Until then use the list below by hand
or with an agent and Playwright.

## To do: automated setup

- Not started. Suggested: Playwright tests in the repository, run with one
  command and in CI before publishing, against a temporary MongoDB with made-up
  records and the lists from `reference-lists/`. Never against real data.
- Fake the Cloudinary upload in the browser (`page.route` on
  `api.cloudinary.com`), so tests store no photos.

## What to cover

1. Sign up, sign in, sign out; pages and API refuse visitors who are signed out.
2. Login after a lost connection: tab return while offline; connection lost
   while a page loads; server error; typed text is kept; a real sign-out in
   another tab still signs out.
3. Upload form: alliance fills order and class; alliance from another order
   asks first (list, full name typed, Enter, quick click on save); order only;
   class only; species 1 and 2 only from the list, species 3 free.
4. Save, edit (also a record with an old species name), delete; other users'
   records cannot be changed, deleted or exported.
5. Explore: vegetation type, country, state, combined search; map markers match
   the list; My observations shows only own records.
6. Export: CSV, ZIP with photos.
7. Coordinates from the map; dark theme; phone width; a second browser.
8. `pnpm run build`.

## Last full run: 29 Dec 2026

On `feature/refinement-customer-feedback`, local copy of the database, new
lists loaded: all of the above passed in Chromium; login recovery, alliance,
species, dark theme and map also in Firefox. Sign-up was tested through the API
only. ZIP export is slow (16-27 s for 5 original photos). Not tested: real
upload to Cloudinary, Google sign-in, Safari, a real phone, photo date and GPS
from EXIF, month/year filters and sorting, the "images only" export.
