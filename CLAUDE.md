# Habitat Visualiser

Next.js app in `habitat-app/` (MongoDB, NextAuth, Cloudinary for images). Deployment: `habitat-app/DEPLOYMENT.md`.

## Notes for agents

Open issues, decisions and history are written down in `habitat-app/docs/notes/`. Read the relevant note before working on a related area, and add or update a note when you leave something unfinished. When you add a note, list it here and in `habitat-app/AGENTS.md` with one line saying what it covers and when to read it.

- `habitat-app/docs/notes/image-upload-size.md` — photos upload directly from the browser to Cloudinary (signed, 10 photos, 10 MB / 25 MP each) and display through Cloudinary URL transformations; decisions, security checklist and owner to-dos are there. Do not add image compression: original-quality images are required.
- `habitat-app/docs/notes/email-verification.md` — email/password signup must verify the email (link sent over SMTP, Brevo) before login; existing accounts and Google sign-in are unaffected. Security decisions, settings, Brevo and DNS (SPF/DKIM/DMARC) setup, local testing with and without real email, production checklist, troubleshooting. Read before touching signup, login, `src/lib/mailer.js` or `src/lib/emailVerification.js`.
- `habitat-app/docs/notes/email-verification-go-live.md` — step-by-step go-live checklist for email verification: who does what, Brevo setup, the DNS records (SPF, DKIM, DMARC) with a message for the DNS person, server settings, live test, troubleshooting. Read before deploying email verification or changing its production setup.
- `habitat-app/docs/notes/upload-security-backlog.md` — postponed security work for upload and signup (rate limits on signing, registration and login; email/Google verification; Cloudinary cleanup and account settings). Read before touching `/api/upload/sign` or `/api/auth/register`.
- `habitat-app/docs/notes/vegetation-type-search.md` — the vegetation type search matches alliance, order and class; what older records store, and the test checklist still to run before merging.
- `habitat-app/docs/notes/export-format.md` — export ZIP/CSV naming and columns, and the vegetation code backfill the owner still has to run.
- `habitat-app/docs/notes/customer-feedback-integration.md` — integration test of the customer feedback branches (Dec 2026): merge order, conflicts, results and what is still to do.

## Working rules

- After every change, big or small, check that existing behavior still works and is not impacted. Look at everything that uses the code you touched (callers, other components, API consumers, edit mode as well as create mode) and say what you checked and what you could not test.
- Keep changes limited to what was asked. Do not alter unrelated behavior.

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
