<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Habitat Visualiser (Vegif): where to find what

Paths below are relative to this folder (`habitat-app/`). The repository root `../CLAUDE.md` has the
working rules (pnpm only, Node version, dependency and security rules, check callers after every change);
follow them too.

- `DEPLOYMENT.md`: how the app is deployed (Docker, `.env.local`, reverse proxy, updates).
- `.env.local.example`: every setting the app reads, without values. Real values live only in `.env.local`
  (git-ignored); never commit them or copy them into notes.

### Feature notes (`docs/notes/`)

Open issues, decisions, procedures and test history per feature. Read the relevant note before working on
that area, and update it when you change the feature or leave something unfinished.

- `docs/notes/email-verification.md`: email/password signup must verify the email (link sent over SMTP,
  Brevo) before login; existing accounts and Google sign-in are unaffected. Security decisions, settings,
  Brevo and DNS (SPF/DKIM/DMARC) setup, how to test locally with and without real email, production
  checklist, troubleshooting. Read before touching signup, login, `src/lib/mailer.js` or
  `src/lib/emailVerification.js`.
- `docs/notes/email-verification-go-live.md`: step-by-step go-live checklist for email verification (who
  does what, Brevo, DNS records SPF/DKIM/DMARC with a message for the DNS person, server settings, live
  test, troubleshooting). Read before deploying email verification or changing its production setup.
- `docs/notes/upload-security-backlog.md`: postponed security work for upload and signup (rate limits on
  signing, registration and login; Cloudinary cleanup and account settings). Read before touching
  `/api/upload/sign` or `/api/auth/register`.
- `docs/notes/image-upload-size.md`: photos upload directly from the browser to Cloudinary (signed,
  10 photos, 10 MB / 25 MP each) and display through Cloudinary URL transformations. Do not add image
  compression: original-quality images are required.
- `docs/notes/vegetation-type-search.md`: the vegetation type search matches alliance, order and class;
  what older records store, and the test checklist.
- `docs/notes/export-format.md`: export ZIP/CSV naming and columns, and the vegetation code backfill.
- `docs/notes/customer-feedback-integration.md`: integration test of the customer feedback branches
  (Dec 2026): merge order, conflicts, results and what is still to do.

When you add a note for a feature, list it here and in `../CLAUDE.md` ("Notes for agents"), with one line
saying what it covers and when to read it.
