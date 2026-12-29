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

- The lists are in `reference-lists/` at the top of the repository (owner's
  decision, 25 Dec 2026: the data is not secret). They must stay out of the
  build and the Docker image; the server loads them into the database.
- Species 1 and 2 accept only names on the list, species 3 is for other names
  (customer's wording). Names already on old records stay allowed. While no
  list is loaded, species 1 and 2 accept any text, so the app can be updated
  before the list is loaded.
- The class stays the one mandatory vegetation field. Choosing an alliance or
  order fills it in, so any one of the three is enough.
- Alliance after an order or class is chosen (29 Dec 2026): the list shows the
  matching alliances; typed text also shows alliances of other orders under a
  heading, and choosing one asks before order and class change. The order field
  still lists only orders of the chosen class.
- Point 4 (29 Dec 2026): a login check that failed while a page was loading also
  showed the user as signed out. `SessionRecovery` in `auth-provider.jsx` asks
  the server again and restores the login without a reload. It uses the message
  next-auth 4 sends between tabs (`nextauth.message`); check it when upgrading
  next-auth. The edit form loads its record only once, so this cannot overwrite
  typed text.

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
