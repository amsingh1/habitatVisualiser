# Email verification for email/password signup

Status: **implemented, tested locally with real email (2026-12-12), not yet deployed.** Production needs the
SMTP settings on the server and the vegif.eu DNS records (see "Production checklist").

Email service in use: **Brevo** (SMTP). Any SMTP service works; only the settings change.

**Going live:** follow the checklist in `email-verification-go-live.md`.

## How it works

1. `/api/auth/register` creates the user with `emailVerificationRequired: true` and a verification token, and
   sends an email with the link `NEXTAUTH_URL/auth/verify-email?token=...`. The signup form shows "Check your
   email" and does **not** log the user in.
2. The link opens `/auth/verify-email`, which POSTs the token to `/api/auth/verify-email`. On success
   `emailVerified` is set, the token is removed, and the user is sent to the login page with a success message.
3. Login (`CredentialsProvider.authorize` in `src/app/api/auth/[...nextauth]/route.js`) refuses accounts that
   have `emailVerificationRequired` and no `emailVerified`, with the error `EMAIL_NOT_VERIFIED`. The sign-in
   form then explains this and offers "Send verification email again".
4. `/api/auth/resend-verification` sends a fresh link (the old one stops working).

Code: `src/lib/emailVerification.js` (tokens, address check, email text), `src/lib/mailer.js` (SMTP via
nodemailer), `src/components/auth/ResendVerification.jsx`, `src/app/auth/verify-email/`, the three routes in
`src/app/api/auth/`, and the fields in `src/models/User.js`.

## Decisions

- **Existing accounts are not affected.** Accounts created before this change have no
  `emailVerificationRequired` field and keep logging in as before. No database migration is needed. To also
  require verification for them, set `emailVerificationRequired: true` on those users in MongoDB; they can then
  use "Send verification email again" on the login page. Not done by default so nobody is locked out.
- **Google sign-in needs no email from us**: Google has already verified the address (`emailVerified` is set
  on creation). The `signIn` callback refuses a Google login unless Google's profile says
  `email_verified: true` (always true for Gmail; can be false for a Google account made with another address
  that was never confirmed). Refused users see next-auth's "Access Denied" page.
- **Google takes over a pending password signup.** If an email/password account for the same address is
  still waiting for verification, a Google sign-in (Google-verified address) marks it verified, sets
  `provider: 'google'`, uses Google's name, and removes the password and pending link, so whoever chose that
  password cannot use it. Verified and older accounts are left unchanged.
- A pending signup whose link has expired is deleted when someone registers that email again, so an address
  cannot be blocked for good by signing up with it and never verifying.
- If sending the email fails, the new account is removed again and the user sees "We could not send the
  verification email", so they can retry.
- `nodemailer` 10 is used. `next-auth` 4 lists `nodemailer ^7` as an optional peer (only for its own Email
  provider, which this app does not use), so pnpm shows an "unmet peer" warning; it is harmless.

## Form messages

Signup, login and "Send verification email again" check the fields themselves (`noValidate`, no browser
popups) and show a red message under the field that is wrong (`src/components/auth/FieldError.jsx`); typing
in the field removes it, and the first wrong field gets the focus.

- **Email rule:** one shared file, `src/lib/emailAddress.js`, used by the forms and by the API routes, so both
  always agree. `emailAddressProblem()` says what is wrong in plain words (missing @, two @, nothing before or
  after the @, no dot in the domain, dot in the wrong place, spaces, several addresses, characters not
  allowed, too long). The API returns the same message with `field: 'email'`.
- **Signup:** name, email (strict rule), password, repeat password (must match).
- **Login:** only "email filled in and contains @" and "password filled in". The strict rule is **not** used
  at login, because older accounts were created before it existed and must still be able to log in.
- **Resend:** strict rule. When the address comes from the login form (no field shown), the message appears
  below the button.

## Security

- **Tokens:** 32 random bytes; only a SHA-256 hash is stored, so a database leak does not expose working
  links. Valid 24 hours, single use (one atomic update verifies and removes it).
- **Mail scanners:** the link opens a page that POSTs the token; a scanner that only opens (GETs) the link
  does not use it up.
- **Link target:** built from `NEXTAUTH_URL` only, never from the request's Host header.
- **One plain address only:** signup and resend refuse lists (`a@x.org, b@y.org`), display names
  (`"Name" <a@x.org>`), spaces, misplaced dots (`a..b@x.org`, `.a@x.org`, `a@x..org`), addresses without a
  dot in the domain, and addresses over 254 characters (apostrophes, `+` and subdomains are fine). Without this, nodemailer sends one signup's
  email to every address in the list, which would let anyone use the signup form to send email from our
  domain (checked: it does).
- **No user-typed text in the email:** the greeting is a fixed "Hello,". Anyone can sign up with someone
  else's address, so the typed name would reach a stranger in an email from our domain.
- **Account discovery:** resend gives the same answer whether or not an account exists. Signup and login
  still say "User already exists" / "No user found", as before this change.
- **Logs:** with `SMTP_HOST` empty and outside production, the email including its link is printed to the
  server log (local testing only). In production nothing is printed; a missing `SMTP_HOST` is an error. A
  failed SMTP login logs nodemailer's error, which does not contain the password (checked).
- **Transport:** SMTP must use TLS (port 465) or STARTTLS (other ports); unencrypted SMTP is refused.
- **Secrets:** SMTP settings live only in `.env.local` (git-ignored, locally and on the server). Never commit
  them or paste them into chats, tickets or notes.
- **Known gap:** no rate limit per IP yet (see "Still open").

## Settings

In `habitat-app/.env.local` (locally) and the server's `.env.local` (docker-compose reads it):

| Variable | Value | Note |
|---|---|---|
| `SMTP_HOST` | `smtp-relay.brevo.com` | Empty = emails are only printed to the log (development only) |
| `SMTP_PORT` | `587` | 587 = STARTTLS, 465 = TLS |
| `SMTP_USER` | Brevo "Login" (SMTP tab) | Not an inbox and not the sender address |
| `SMTP_PASSWORD` | Brevo **SMTP key** (starts with `xsmtpsib-`) | Not an API key (`xkeysib-`), not the Brevo account password |
| `EMAIL_FROM` | `"Vegif <no-reply@vegif.eu>"` | Must be a sender/domain verified in Brevo |
| `NEXTAUTH_URL` | `http://localhost:3001` locally, the real `https://` address in production | The email link is built from it |

Only SMTP is used; Brevo's API settings and API keys are not needed.

## Procedures

### Set up Brevo

1. Brevo → **SMTP & API** → tab **SMTP settings**: copy server, port and Login.
2. **Generate a new SMTP key**; copy it immediately (shown once). Use separate keys for local testing (with an
   expiry) and production (no expiry, or a long one with a reminder: an expired key silently stops signups).
3. **Senders, Domains & Dedicated IPs → Senders**: add and confirm the sender address. A freemail sender
   (gmail.com etc.) works for testing but Brevo marks it "not recommended" and mail may land in spam.
4. **Domains → Add a domain** `vegif.eu`: Brevo lists the DNS records to add (see "DNS").
5. **Security → Authorized IPs**: Brevo can refuse SMTP from unlisted IPs (`525 5.7.1 Unauthorized IP
   address`). Authorize an IP before sending from it; see the local and production steps below.

### DNS for vegif.eu (SPF, DKIM, DMARC)

Done by whoever manages the vegif.eu DNS, with the exact records Brevo shows under Domains:

- **SPF** (TXT starting `v=spf1`): a domain may have only **one**; if one exists, extend it instead of adding
  a second.
- **DKIM**: Brevo's signing key records; copy values exactly (long values break if cut).
- **DMARC** (TXT on `_dmarc`): keep an existing one rather than adding a second.
- Do not change existing MX or other email records.

Then click Authenticate/Verify in Brevo (DNS can take minutes to hours). Until this is done, send from a
confirmed personal sender only for testing.

### Test locally without sending email

Leave `SMTP_HOST` empty, or override the SMTP settings on the command line so `.env.local` stays unchanged
(Next.js never replaces a variable that is already set, even when it is empty):

```
SMTP_HOST= SMTP_USER= SMTP_PASSWORD= NEXT_TELEMETRY_DISABLED=1 pnpm exec next dev -p 3001
```

The verification email, with its link, is printed to the server log. Use addresses under `@example.test`
for test accounts. Do not run automated tests against a server that has real SMTP settings: emails to
made-up addresses bounce and harm the sender reputation.

### Test locally with real email

1. Fill in the SMTP settings in `.env.local`; keep `NEXTAUTH_URL=http://localhost:3001`.
2. Authorize your current public IP in Brevo (Security → Authorized IPs).
3. Optional check without sending: nodemailer `verify()` with the same settings as `src/lib/mailer.js`.
4. Start the app (`pnpm run dev` or `next dev -p 3001`), sign up with a real address you can read.
5. Open the email **on the same computer**: the link points to `localhost`, so it does not work on a phone.
6. Click the link, then log in.
7. Afterwards remove your home IP from Brevo's Authorized IPs (home IPs change).

Once vegif.eu is authenticated: set `EMAIL_FROM="Vegif <no-reply@vegif.eu>"`, send one test, and in Gmail
open the email → ⋮ → **Show original**: SPF, DKIM and DMARC must all say **PASS**.

### Production checklist

1. vegif.eu authenticated in Brevo (DNS done) and `no-reply@vegif.eu` usable as sender.
2. A production SMTP key (separate from the local one).
3. Server `.env.local`: the five SMTP variables, `EMAIL_FROM="Vegif <no-reply@vegif.eu>"`, and
   `NEXTAUTH_URL` = the real `https://` site address.
4. Brevo → Security → Authorized IPs: add the **server's** public IP, then turn on blocking of unauthorized IPs.
5. Recreate the app container so it reads the new values: `docker compose up -d --force-recreate nextjs-app`
   (a plain `docker compose restart` keeps the old values).
6. Sign up once with a real address, check the email arrives in the inbox, click the link (works on any
   device now), log in. Check "Show original" for SPF/DKIM/DMARC PASS.

### Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Signup says "We could not send the verification email" | Server log (`docker compose logs nextjs-app`) shows the SMTP error |
| `525 5.7.1 Unauthorized IP address` | Authorize the sending IP in Brevo → Security → Authorized IPs |
| `EAUTH` / `535` | Wrong `SMTP_USER` or `SMTP_PASSWORD` (must be the SMTP key, not an API key) |
| Email in spam | Domain not authenticated yet, or freemail sender; finish the DNS step |
| Link opens nothing on a phone | Local test: the link points to `localhost`; open it on the computer running the app |
| "Invalid or has expired" | Link older than 24 h, already used, or replaced by a resend; request a new one |
| Login says "Please verify your email address first" | Account not verified yet; use "Send verification email again" |

## Tested

- **2026-12-02 (sandbox):** route handlers against an in-memory User stand-in with a local test mail server;
  pages with mocked API answers.
- **2026-12-11 (local, Next 16.5.1 / Mongoose 9, local MongoDB, no SMTP):** in a browser (Playwright,
  Firefox): signup, login refused before verifying, resend with cooldown, old/made-up/expired links refused,
  verify, login after, accounts created before this change still log in. Signup API: re-register after expiry,
  while pending, and for a verified address. Google `signIn` callback called directly (no real Google login):
  unverified Google address refused, new Google user created, pending account taken over (old password then
  refused), verified and older accounts unchanged.
- **2026-12-12 (local, real email through Brevo, freemail sender):** SMTP login accepted, signup email
  delivered to the inbox (not spam), login refused before verifying, link verified the account, login after.
- **2026-12-12 (signup form, browser):** the browser's own check stops most malformed addresses with a small
  popup ("Please enter an email address"); `a@b`, `a@example` and `a..b@example.test` pass the browser and
  are refused by the app with a visible message.
- **2026-12-12 (form messages, browser):** each wrong-address case shows its own message under the field
  and sends nothing to the server; empty fields and different passwords show messages; valid signup, an
  existing address ("User already exists"), wrong password, an older account's login and the unverified-login
  "send again" path still work.
- **2026-12-12 (security review):** lists, display names, spaces and over-long addresses refused at signup and
  resend; normal addresses including `first.last+tag@sub.domain` accepted; email greeting contains no typed
  text; Google takeover uses Google's name; SMTP login errors contain no password; no secrets or personal data
  in the committed files.
- **2026-12-12 (whole app, before the pull request):** locked install (`--frozen-lockfile`), lint (same 12
  findings as main, none in changed files), build. Development mode, email off: logged-out pages and APIs
  (private ones answer 401 or redirect to login); new user signup, login refused before verifying, verify,
  login; logged in: home, Explore (search, autocomplete, year filter, sort, advanced search, map), upload page
  and upload signing (no secret returned), create, list, edit a record, CSV download, Community leaderboards,
  sign out from the menu. Production mode (`next start`, email off): pages, signup fails cleanly with no
  account left and no link in the log, field messages, login of an account created before this change.
  Not tested: a real photo upload to Cloudinary, the ZIP download (fetches photos from Cloudinary), deleting
  records. Seen, not changed (same on main): the Explore suggestion list stays open after Enter until you
  click elsewhere.
- **Not tested yet:** a real Google OAuth round trip; sending from `no-reply@vegif.eu` (waits for DNS);
  production.

## Still open

- **Rate limits per IP on signup, login and resend** (`upload-security-backlog.md` items 2 and 3). The
  per-account cooldown does not stop someone signing up many different addresses, which sends one email each
  from our Brevo account (quota, sender reputation). Recommended before or soon after going live.
- Email addresses are matched exactly as typed (case-sensitive), as before this change.
- After verifying, the login page URL contains the email address (`?verified=1&email=...`), so it appears in
  browser history.
- No "forgot password" flow yet.
