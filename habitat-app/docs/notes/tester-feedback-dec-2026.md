# Tester feedback (December 2026)

All points are collected on `feature/refinement-customer-feedback` (from `main`
f323f53). Test and review that branch, then merge it to `main`; merging to
`main` publishes a new image. The branch names below are the separate parts it
was merged from. All five were tested together on a production build with a
temporary MongoDB, a simulated Cloudinary and the real lists.

| Point | Branch | State |
|---|---|---|
| 1. Alliance first, then order, class | `feature/vegetation-field-order` | built |
| 2. New vegetation type list | `feature/vegetation-list-2025` | import script built, list not loaded on the server |
| 3. Species list for dominant species 1 and 2 | `feature/species-dropdown` | built, list not loaded on the server |
| 4. Signed out after a lost connection | `fix/login-after-connection-loss` | built |
| 5. Unreadable text with a dark theme | `fix/dark-theme-text` | built |
| 6. Photo date missing (Motorola G24 Power) | - | later; needs an original photo from that phone |
| 7. Phone app | - | later |

Decisions:

- **The lists are private.** The owner does not want them in the repository
  (which is public) and they must not go into the Docker image. `.xlsx` and
  `.tsv` files are ignored by git and Docker. The owner keeps the files.
- Species 1 and 2 accept only names on the list, species 3 is for other names
  (customer's wording). Names already on old records stay allowed. While no
  list is loaded, species 1 and 2 accept any text, so the app can be updated
  before the list is loaded.
- The class stays the one mandatory vegetation field. Choosing an alliance or
  order fills it in, so any one of the three is enough.

To do:

- Load both lists on the server: `scripts/import-vegetation-types.mjs` and
  `scripts/import-species.mjs` (usage at the top of each; report only without
  `--apply`). Back up first. Then see the code backfill in `export-format.md`.
- The report of the vegetation script shows which existing records use names
  that are not in the new list; this has not been checked on the live data.
- Point 6: `HabitatUpload.jsx` reads only `DateTimeOriginal`; photos with only
  `CreateDate` or `ModifyDate` get no date. Also: `toISOString()` shifts photos
  taken shortly after midnight to the previous day, and a record without a date
  is saved with today's date without telling the user.
