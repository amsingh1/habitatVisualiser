# Customer feedback round (Nov 2026): integration test

Tested 2026-12-11 on a local integration branch `integration/customer-feedback`
(not pushed), built from `main` 35ac80c plus, in this order:

1. `fix/site-name-overwritten`: typed site name kept in State/Region (customer point 5, IMPORTANT)
2. `ccr-5bc50061-mwxere`: Vegetation type search also finds orders and classes (point 3)
3. `feature/export-files-and-columns`: one image folder, unique names, Alliance name, Latitude/Longitude (points 8-10); codes saved again
4. `chore/title-wording` incl. local commit ad69c36: wording, "(all times)", site name "Vegif" (points 1, 2, 4, 6, 7)
5. `fix/location-search-any-word`: State/Region search matches the start of any word (follow-up to point 5)
6. `security/next-upgrade`: Next.js 16.4.3 -> 16.5.1

Conflicts: `CLAUDE.md` (both notes lines kept) and the three search APIs
(`all-search`, `my`, `autocomplete`): Vegetation type uses `vegTypeCondition`,
State/Region uses `wordStartRegex`, other fields start-of-field as before.

## Result

All customer points pass in the browser (Playwright, Firefox) against the
production build with the local test database: site name kept on edit and
codes filled on the same save; order/class search on Explore, My observations,
map and advanced search; code search ("CB02"); location search ("Murnau" yes,
"varia" no); export ZIP/CSV/images-only; all wording. Lint: the same 4 errors
as `main`, none new.

## Found during testing

- `main` (Next.js 16.4.3) no longer builds: `next build` stops with
  `SecurityFatalError`. The Next.js upgrade must go in with or before anything else.
- `pnpm audit` still reports mongodb, mongoose, cross-spawn, glob, minimatch
  advisories (also on `main`); CI blocks on high/critical. Separate task
  (mongodb fix needs driver 7.8+, a major bump).

## Still to do

- Merge to `main` via PRs, owner decision. Each feature branch is still on
  Next.js 16.4.3 until rebased on the upgrade.
- Vegetation code backfill (`scripts/backfill-veg-codes.mjs`): report-only run on the
  local DB: 19 records, 17 to update, 0 not found. Not applied. On the live
  database: back up first, then report, then `--apply`.
- Not tested: location from photo GPS and map click (need a real photo upload),
  codes on a newly created record (needs a photo upload), records created
  before 25 Mar 2026 (none in the local DB).
- "Record code" in export file names is read as EVC_code (owner decision);
  confirm with the customer.
- Email verification (owner's own feature): not yet tested.
