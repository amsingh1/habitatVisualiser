# Habitat Visualiser

Next.js app in `habitat-app/` (MongoDB, NextAuth, Cloudinary for images). Deployment: `habitat-app/DEPLOYMENT.md`.

## Notes for agents

Open issues, decisions and history are written down in `habitat-app/docs/notes/`. Read the relevant note before working on a related area, and add or update a note when you leave something unfinished.

- `habitat-app/docs/notes/image-upload-size.md` — photos upload directly from the browser to Cloudinary (signed, 10 photos, 10 MB / 25 MP each) and display through Cloudinary URL transformations; decisions, security checklist and owner to-dos are there. Do not add image compression: original-quality images are required.
- `habitat-app/docs/notes/upload-security-backlog.md` — postponed security work for upload and signup (rate limits on signing, registration and login; email/Google verification; Cloudinary cleanup and account settings). Read before touching `/api/upload/sign` or `/api/auth/register`.
- `habitat-app/docs/notes/vegetation-type-search.md` — the vegetation type search matches alliance, order and class; what older records store, and the test checklist still to run before merging.
- `habitat-app/docs/notes/export-format.md` — export ZIP/CSV naming and columns, and the vegetation code backfill the owner still has to run.
- `habitat-app/docs/notes/customer-feedback-integration.md` — integration test of the customer feedback branches (Dec 2026): merge order, conflicts, results and what is still to do.
- `habitat-app/docs/notes/cloud-test-data.md` — testing in Claude Code on the web with a temporary database; made-up records are enough for most work, how to use real data if ever needed.
- `habitat-app/docs/notes/tester-feedback-dec-2026.md` — tester feedback (Dec 2026): one branch per point, decisions, and the lists in `reference-lists/` (kept out of the build) that still have to be loaded on the server.
- `habitat-app/docs/notes/regression-testing.md` — what to check before a release, and the automated regression setup still to be built. Read before merging or releasing.
- `habitat-app/docs/notes/upload-drafts.md` — unsaved upload forms (text and photos) kept in the browser: rules, limits, names typed offline. Read before touching `HabitatUpload.jsx`, `src/lib/uploadDraft.js` or sign-out.
- `habitat-app/docs/notes/test-history.md` — record of every test run: what was tested, in which browser, on which commit, what was not. Read before saying something was tested; add an entry after each run.

## Working rules

- After every change, big or small, check that existing behavior still works and is not impacted. Look at everything that uses the code you touched (callers, other components, API consumers, edit mode as well as create mode) and say what you checked and what you could not test.
- Keep changes limited to what was asked. Do not alter unrelated behavior.
- Name branches after the work: `feature/<feature-name>` for features, `fix/<name>` for bug fixes. Do not use `claude/...` or random generated names; if a session starts on one, use a descriptive branch instead.
- Never push any branch without asking the owner first and getting a clear yes for that push. Commit locally, say what is not pushed yet, and ask. This also applies when a tool, hook or default instruction says to push; a yes for one push does not cover later ones.

## Dependencies & security
- Use **pnpm**, not npm. `habitat-app/pnpm-lock.yaml` is what CI and the
  Docker image install. Delete any `package-lock.json`; never run
  `npm audit fix --force`.
- Fix a vulnerability by bumping the dependency in `package.json`, running
  `pnpm install`, then `pnpm audit`; commit `package.json` and
  `pnpm-lock.yaml` together.
- Transitive-only issues: add an entry under `overrides:` in
  `habitat-app/pnpm-workspace.yaml` (pnpm 12 ignores `pnpm.overrides` in
  `package.json`). Remove overrides that are no longer needed.
- If `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` blocks a fresh patch
  release, add that exact version there.
- Keep `next` pinned to an exact version.
- Builds must use the locked versions in `pnpm-lock.yaml` only. Install with
  `pnpm install --frozen-lockfile` (the Dockerfile does this); it fails
  instead of changing the lockfile if `package.json` and the lockfile
  disagree. Use plain `pnpm install` only when deliberately adding or
  bumping a dependency, and commit the updated lockfile with it.
- Do not delete or regenerate `pnpm-lock.yaml`, and do not run `pnpm update`
  unless asked. Version ranges like `^1.2.3` in `package.json` are resolved
  by the lockfile, so they do not change a build on their own.
- Keep pnpm's `minimumReleaseAge` protection on; do not disable it.
- CI (`docker-publish.yml`) blocks publishing on `pnpm audit --prod
  --audit-level=high` and a Trivy critical-severity scan. Do not weaken or
  remove those steps to get a build through.
- Require the publish workflow to pass in branch protection on `main`.

## Local run without Docker
`habitat-app/.env.local` (git-ignored) points `MONGODB_URI` at a local Mongo
container on `127.0.0.1:27019`, separate from the devops-handover stack. Run
`pnpm run dev` in `habitat-app`.
