# Email verification for email/password signup

Status: **implemented 2026-12-02**, not yet deployed. Needs SMTP settings on the server before it can be
used (see "Owner to-dos").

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

Code: `src/lib/emailVerification.js` (tokens, email text), `src/lib/mailer.js` (SMTP via nodemailer),
`src/components/auth/ResendVerification.jsx`, `src/app/auth/verify-email/`.

## Decisions

- **Existing accounts are not affected.** Accounts created before this change have no
  `emailVerificationRequired` field and keep logging in as before. To also require verification for them,
  set `emailVerificationRequired: true` on those users in MongoDB; they can then use "Send verification
  email again" on the login page. Not done by default so nobody is locked out by surprise.
- **Google sign-in needs no email from us**: Google has already verified the address (`emailVerified` is set
  on creation). The `signIn` callback refuses a Google login unless Google's profile says
  `email_verified: true` (always true for Gmail; can be false for a Google account made with another address
  that was never confirmed). Refused users see next-auth's "Access Denied" page.
- **Google takes over a pending password signup.** If an email/password account for the same address is
  still waiting for verification, a Google sign-in (with a Google-verified address) marks it verified, sets
  `provider: 'google'` and removes the password and pending link, so whoever chose that password cannot use
  it. Verified and older accounts are left unchanged. (Taken from the earlier local version "A", which is
  kept on the local branch `email-verification-a`.)
- Only a SHA-256 hash of the token is stored. Links are valid 24 hours and work once.
- At most one verification email per account per minute.
- Resend answers the same way whether or not the email is registered, so it cannot be used to find accounts.
  (Signup itself still says "User already exists", as before.)
- A pending, unverified signup whose link has expired is deleted when someone registers that email again,
  so an address cannot be blocked for good by signing up with it and never verifying.
- If sending the email fails, the new account is removed again and the user sees "We could not send the
  verification email", so they can retry.
- The link is built from `NEXTAUTH_URL`, never from the request's Host header.
- SMTP must use TLS (port 465) or STARTTLS (other ports); unencrypted SMTP is refused.
- Development: without `SMTP_HOST`, the email (with the link) is printed to the server console instead.
  In production a missing `SMTP_HOST` is an error.
- `nodemailer` 10 is used. `next-auth` 4 lists `nodemailer ^7` as an optional peer (only for its own Email
  provider, which this app does not use), so pnpm shows an "unmet peer" warning; it is harmless.

## Owner to-dos

- Choose an SMTP service and put its settings in the server's `.env.local` (`SMTP_HOST`, `SMTP_PORT`,
  `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM`), then restart the app container.
- For good delivery (not landing in spam) verify the `vegif.eu` domain at the email service (SPF/DKIM DNS
  records) and send from an address on that domain, e.g. `no-reply@vegif.eu`.
- After deploying, test once: sign up with a real address, click the link, log in.

## Tested (2026-12-02)

- Route handlers run in Node against an in-memory stand-in for the User collection, sending real email over
  SMTP+STARTTLS to a local test mail server: signup, unverified login refused, wrong password unchanged,
  resend + cooldown, old link invalid after resend, link single-use, expired link, re-register after expiry,
  legacy accounts unaffected, mail failure rolls back the account, production without SMTP fails cleanly.
- Pages checked in a browser against the production build with mocked API answers.
- **Not tested against a real MongoDB** (no MongoDB available in that sandbox): run the to-do test above.

## Tested locally (2026-12-11, on Next 16.5.1 / Mongoose 9, local MongoDB, SMTP_HOST empty)

- Browser (Playwright, Firefox): signup shows "Check your email" and the link is printed to the server log;
  login before verifying is refused with "send again"; resend respects the 1-minute cooldown, then sends a new
  link; the old link, a made-up link and an expired link are refused; the new link verifies and redirects to
  login; login then works; an account created before this change (no `emailVerificationRequired`) logs in.
- Signup API: re-register after expiry replaces the pending account; while pending it answers "waiting for
  verification"; a verified address answers "User already exists".
- Google `signIn` callback called directly against the local database (no real Google login): unverified
  Google address refused and no user created; new Google user created verified; pending password account
  taken over (password removed, old password then refused at login); verified and older accounts unchanged.
- Not tested: a real Google OAuth round trip, and real SMTP delivery (needs the production settings).

## Still open

- Rate limits per IP on signup/login/resend (`upload-security-backlog.md` items 2 and 3).
- Email addresses are matched exactly as typed (case-sensitive), as before this change.
- No "forgot password" flow yet.
