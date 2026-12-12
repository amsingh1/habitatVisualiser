# Email verification: go-live checklist

What has to be prepared, by whom, and how to check it, before email verification goes live on
**vegif.eu**. Technical background and decisions are in `email-verification.md`; this file is the
step-by-step list.

Never put keys or passwords in this file, in tickets or in chat. They belong only in the server's
`.env.local`.

## Who does what

| Who | What |
|---|---|
| **You (app owner)** | Brevo account: domain, sender, production SMTP key, authorized IP. Final test. |
| **DNS person** (manages vegif.eu) | Adds the DNS records that Brevo shows (SPF, DKIM, DMARC, Brevo code). |
| **Server admin** (can be you) | Server `.env.local`, deploy the new version, recreate the container. |

## Order

1. Merge the pull request when CI is green.
2. Brevo: add the domain vegif.eu and send its DNS records to the DNS person.
3. DNS person adds the records; wait until Brevo shows vegif.eu as authenticated.
4. Brevo: sender `no-reply@vegif.eu`, production SMTP key, server IP.
5. Server: `.env.local`, deploy, recreate the container.
6. Test live.

Steps 1 and 2 can happen at the same time. Do not go live (step 5) before step 3 is done, or the
verification emails will land in spam.

---

## 1. Pull request

- [ ] CI (`docker-publish.yml`) is green on the pull request.
- [ ] Pull request merged into `main`; the new image is built and published by CI.

## 2. Brevo: add the domain

- [ ] Brevo → **Settings → Senders, Domains & Dedicated IPs → Domains → Add a domain** → `vegif.eu`.
- [ ] Brevo now lists the DNS records for vegif.eu. Copy them **exactly** (type, name/host, value) into the
      message for the DNS person (section 3).

## 3. DNS records (SPF, DKIM, DMARC): what they are and how they are added

Yes, they have to be added to the **vegif.eu domain**, at the company or service that manages its DNS
(the registrar where the domain was bought, or a DNS service such as Cloudflare). Whoever has the login
there adds them. They do **not** go into the app or the server.

### What each record does

| Record | In plain words | Type |
|---|---|---|
| **Brevo code** | Proves to Brevo that we own vegif.eu. | TXT |
| **DKIM** | Brevo signs every email with a key; this record publishes the matching public key, so Gmail, Outlook etc. can check the email really comes from us and was not changed. | TXT or CNAME (as Brevo shows) |
| **SPF** | List of servers allowed to send email for vegif.eu. Brevo may or may not ask for it; add it only if Brevo lists it. | TXT starting with `v=spf1` |
| **DMARC** | Tells receivers what to do with an email that claims to be from vegif.eu but fails the checks above, and where to send reports. | TXT on the name `_dmarc` |

Without them, verification emails are likely to land in **spam**, and users cannot finish signing up.

### What the records look like

The **values come from Brevo**; the lines below only show the shape. Do not copy these example values.

| Type | Name / Host | Value (example shape only) |
|---|---|---|
| TXT | `@` (the domain itself) | `brevo-code:…` (code from Brevo) |
| CNAME or TXT | something like `brevo1._domainkey` | as shown in Brevo |
| CNAME or TXT | something like `brevo2._domainkey` | as shown in Brevo |
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:<an address you read>` |
| TXT | `@` | `v=spf1 include:… ~all` (only if Brevo lists SPF) |

Tips for whoever adds them:

- **Name/Host field:** DNS panels differ. For the domain itself some want `@`, some want it empty, some want
  `vegif.eu`. For the others some want `_dmarc`, some want `_dmarc.vegif.eu`. Use what the panel expects;
  do not end up with `_dmarc.vegif.eu.vegif.eu`.
- **Only one SPF record** per domain. If a TXT record starting with `v=spf1` already exists (for example for
  the domain's own mailboxes), **add Brevo's `include:` to that record** instead of creating a second one.
- **Only one DMARC record.** If `_dmarc` already exists, keep it and tell the app owner.
- **Do not change or delete existing MX records** or other email records; they run the domain's mailboxes.
- Copy DKIM values completely; they are long and break if a character is missing.
- TTL: the default is fine.
- DMARC `p=none` only collects reports and blocks nothing. It is the safe start; after a few weeks without
  problems it can be raised to `p=quarantine`.

### Checking the records

- [ ] Brevo → Domains → vegif.eu → **Authenticate / Verify**: all records show as valid. DNS changes can take
      from minutes to a few hours (sometimes up to 48 h) to be visible.
- [ ] Later, after the live test (section 6): Gmail "Show original" shows SPF, DKIM and DMARC **PASS**.

### Message for the DNS person

Copy, paste the records from Brevo where marked, and send:

> Hi,
>
> We are setting up emails from the Vegif app (account verification emails) through the email service
> Brevo. So that these emails are not marked as spam, could you please add the following DNS records to
> **vegif.eu**?
>
> *[paste the records from Brevo here: type, name/host, value]*
>
> Please note:
> - **SPF:** a domain can have only one SPF record (TXT starting with `v=spf1`). If one already exists,
>   please add Brevo's `include:` part to it instead of creating a second one.
> - **DMARC:** if a `_dmarc` record already exists, please keep it and let me know.
> - Please do **not** change or remove existing MX records or other email settings.
> - Please copy the values exactly; the DKIM values are long and break if a character is missing.
>
> Please let me know when they are added, so I can confirm them in Brevo. It can take a few hours until
> the changes are visible.
>
> Thank you!

## 4. Brevo: sender, key, IP

- [ ] **Sender:** Senders → Add sender → name `Vegif`, email `no-reply@vegif.eu` (possible once the domain
      is authenticated).
- [ ] **Production SMTP key:** SMTP & API → SMTP settings → Generate a new SMTP key, name it
      `vegif-production`. No expiry, or a long one with a calendar reminder: an expired key silently stops
      all signups. Copy it once, straight into the server's `.env.local`.
- [ ] **Server IP:** Security → Authorized IPs → add the server's public IP. **Then** turn on blocking of
      unauthorized IPs (in this order, or production emails are refused).
- [ ] Check the plan's daily sending limit is enough for expected signups.

## 5. Server

- [ ] Server `.env.local` (git-ignored; docker-compose reads it) contains:

      SMTP_HOST=smtp-relay.brevo.com
      SMTP_PORT=587
      SMTP_USER=<Brevo "Login" from the SMTP tab>
      SMTP_PASSWORD=<the production SMTP key>
      EMAIL_FROM="Vegif <no-reply@vegif.eu>"
      NEXTAUTH_URL=https://vegif.eu

  `NEXTAUTH_URL` must be the real `https://` address without a trailing slash: the link in the email is
  built from it.
- [ ] Deploy the new version (`docker compose pull`), then recreate the app container so it reads
      `.env.local`: `docker compose up -d --force-recreate nextjs-app`. A plain `docker compose restart`
      keeps the old values.
- [ ] `docker compose logs nextjs-app` shows no SMTP errors at start.

No database change is needed: existing accounts keep logging in as before.

## 6. Live test

- [ ] Sign up on https://vegif.eu with a real address you can read (Gmail's `name+test1@gmail.com` gives a
      fresh address that still arrives in your inbox).
- [ ] The email arrives in the **inbox** (not spam), from `Vegif <no-reply@vegif.eu>`, starting with "Hello,".
- [ ] Gmail: open the email → ⋮ → **Show original**: SPF **PASS**, DKIM **PASS**, DMARC **PASS**.
- [ ] Click the link (works on any device, also a phone): "verified", then the login page.
- [ ] Log in with the new account.
- [ ] Log in with an existing (older) account: still works.
- [ ] Google sign-in still works.
- [ ] Brevo → Transactional → Logs shows the email as delivered.

## 7. After going live

- [ ] Remove the temporary test setup in Brevo: home IP in Authorized IPs, the local test SMTP key, the
      temporary freemail sender.
- [ ] Now and then check Brevo for bounces, spam complaints and the daily limit.
- [ ] Planned: rate limits per IP on signup, login and resend (`upload-security-backlog.md`). Until then,
      someone could sign up many addresses and use up the Brevo quota.
- [ ] After a few weeks without problems: consider DMARC `p=quarantine`.

## If something goes wrong

| Symptom | Check |
|---|---|
| Signup says "We could not send the verification email" | `docker compose logs nextjs-app` for the SMTP error |
| `525 5.7.1 Unauthorized IP address` | Server IP missing in Brevo → Security → Authorized IPs |
| `EAUTH` / `535` | `SMTP_USER` / `SMTP_PASSWORD` wrong (must be the SMTP key, not an API key) |
| Email lands in spam | Domain not authenticated yet, or a DNS record missing; Brevo → Domains |
| Link opens the wrong site or `localhost` | `NEXTAUTH_URL` on the server |
| Settings changed but nothing changed | Container not recreated (`up -d --force-recreate`) |

While email sending does not work, email/password signup fails with a clear message and creates no
account; existing users and Google sign-in are not affected.
