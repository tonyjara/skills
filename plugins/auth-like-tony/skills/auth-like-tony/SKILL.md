---
name: auth-like-tony
description: Set up sign-in the way Tony does it in every project - Better Auth with three ways in and no others, a six-digit code sent by email (emailOTP, hashed, short-lived), Google and Apple; never a password, never a magic link as the method, always on the app's own styled sign-in page with its topbar. Admins are an allowlist in ADMIN_EMAIL enforced in three places (also for Google and Apple), requireAdmin() in every admin page and action, rate limits in the database, email through nodemailer over SMTP with one Mailpit shared by every project on the machine (X-Tags per project) and AWS SES (or any SMTP) in production, Drizzle tables in the project's own schema, noindex, a cookie prefix per project, and OAuth secrets and Apple .p8 keys kept in the kururu vault. Use this whenever a project needs login, auth, sign-in, sessions, an admin panel gate, a sign-in code, one-time code, email OTP, Google or Apple sign-in, "auth like tony", "the usual auth", Better Auth, nodemailer, Mailpit (including several projects sharing one inbox), or protected server actions in a Next.js app, or signing in from a phone over Tailscale in development - even if the user only says "add an admin area" or "I need to log in", and even when only one piece (say, the email transport) is asked for. Agents that need a session use the agent-sessions skill, never a password.
---

# Auth, Tony's way

One recipe, reused across projects: **an admin panel that a short list of people
sign in to with a six-digit code sent by email, or with Google, or with
Apple.** Nothing else. No passwords to reset or leak, no magic links (a link
opens on whatever device holds the mail, and mail scanners click it), no
sign-up page to abuse. If a project needs public user accounts, the three
methods stay the same but the allowlist does not fit; say so and adapt.

Read this file, then pull the code from [references/code.md](references/code.md)
as you build each piece. The code comes from working Next.js 16 projects, with
the project-specific parts marked; copy it, rename, and keep the comments, they
explain the decisions to the next reader.

## The decisions, and why

- **Better Auth: the `emailOTP` plugin plus `socialProviders.google` and
  `socialProviders.apple`.** It owns the tables, the session cookie, code
  hashing and the `/api/auth/*` routes. The code is 6 digits, stored hashed
  (`storeOTP: 'hashed'`), works 10 minutes and dies after 3 wrong tries.
  `sendVerificationOTP` sends only for `type === 'sign-in'` (there are no
  passwords to reset) and only to an address on the list. Google's and Apple's
  buttons are drawn only when their settings are in the environment. No
  email+password, passkey or other provider "just in case": every extra method
  is attack surface for a panel three people use.
- **Admins are the addresses in `ADMIN_EMAIL`**, comma-separated. That list is
  the whole user directory, whichever way someone signs in. An address on the
  list gets its account on first sign-in; taking it off the list locks that
  person out on their next request, because `getSession()` re-checks the list
  every time. No roles table, no admin flag to forget to set.
- **The list is enforced in three places**, on purpose:
  1. `sendVerificationOTP` sends nothing to an address that is not on the list,
     and the form shows the same "if this is a panel account, we sent a code"
     step either way, so nobody can probe which addresses are admins.
  2. Better Auth's `user.create.before` hook refuses to create any other user.
     This is the lock for Google and Apple: a Google account whose address is
     not on the list comes back to `/login?error=` with no user row made.
  3. `getSession()` drops a session whose address has left the list, however
     it was made.
- **Same person, whichever button.** An admin who signed in by code and later
  uses Google with the same address gets the Google account linked to the same
  user (`accountLinking`, Google and Apple trusted: both only hand out verified
  addresses). Apple's "Hide My Email" gives a relay address that is not on the
  list, so an Apple admin chooses "Share My Email".
- **The sign-in page is the app's own**: its topbar, its fonts and colours, the
  form in a card, the code step and the Google/Apple buttons styled like the
  rest of the app. Never a bare unstyled form, never a page that looks like a
  different product.
- **`requireAdmin()` is called by every admin page and every server action
  itself.** The layout also calls it, but a server action can be invoked with
  no layout rendered at all, so the layout's check protects nothing but pages.
  This is the rule most often broken in review; check for it.
- **Rate limiting lives in the database** (`rate_limit` table, `storage:
  'database'`). On serverless every function instance has its own memory, so an
  in-memory counter counts nothing. It is enabled in production only, so local
  testing never trips it.
- **Secrets go through the kururu vault.** The Google client secret and Apple's
  `.p8` key are created by the owner in Google's and Apple's consoles and
  handed over with `vault ask` (the `.p8` as a file item), which writes them
  into `.env`; production gets them with `vault run`. Nobody pastes, prints or
  base64s a secret. The Apple client secret is a JWT that Apple lets live six
  months at most, so the app signs it from the `.p8` itself and nobody renews
  it by hand. Reference section 16.
- **Agents never get a password.** An agent that needs to see a signed-in page
  uses the agent-sessions skill
  (`~/Desktop/Nyto/skills/plugins/agent-sessions/skills/agent-sessions/SKILL.md`):
  an hour's session minted into the database, for its own user.
- **Email goes through nodemailer over SMTP**, one `sendEmail()` helper for the
  whole app. Development points at the machine's shared Mailpit
  (`127.0.0.1:1025`, no user or password). Production points at AWS SES's SMTP
  endpoint, but any SMTP works, which is the point: switching providers is an
  `.env` change. With `SMTP_HOST` empty, emails are printed to the server
  console, so a fresh clone runs without Mailpit installed.
- **One Mailpit for the whole machine, never one per project.** It runs as a
  background service (`brew services start mailpit`): SMTP on `127.0.0.1:1025`,
  inbox on `http://localhost:8025`, up from login and outliving any project's
  dev server. `pnpm dev` checks that it answers and starts the service if it
  does not, so nobody has to remember it. No project starts a Mailpit of its
  own or stops the shared one. See "Several projects at once".
- **Development mail carries `X-Tags: <project>`**, so the shared inbox can be
  filtered to one project (`tag:project` in its search, or the tag in its
  sidebar). `sendEmail()` adds the header only when `NODE_ENV` is
  `development`; production mail never has it.
- **A phone signs in over Tailscale with one switch.** `TAILSCALE_ENABLED=true`
  and `TAILSCALE_IP` in `.env` move Better Auth's `baseURL` to the computer's
  Tailscale address so its origin check passes on the phone, while `localhost`
  stays trusted for the computer. Next 16 also needs that address in
  `allowedDevOrigins`, or the page loads on the phone but never hydrates. The
  email code needs nothing else: there is no link to rewrite, the phone types
  the code. Google and Apple need an HTTPS address registered with them, which
  a Tailscale IP is not. Reference section 15.
- **The tables are in the project's own Drizzle schema** (`schema/auth.ts`),
  migrated with the rest, never generated by Better Auth's CLI into a separate
  place. Column and table names follow what Better Auth's adapter expects
  (`user`, `session`, `account`, `verification`, `rate_limit`).
- **The panel and its login are outside the site's locale routing** and carry
  `X-Robots-Tag: noindex`. If the site is bilingual, the panel's language is a
  cookie, and the code email is sent in the language the login page was shown
  in.

## Several projects at once

Any number of these projects can run side by side. What they share, and what
each keeps to itself:

- **Mail: shared.** Every project sends to `127.0.0.1:1025`, and every message
  lands in the one inbox at `http://localhost:8025`, tagged with the project
  that sent it. The code is in the subject too, so the inbox list alone is
  enough. The inbox keeps Mailpit's default of the latest 500 messages, across
  all projects.
- **Starting and stopping: independent.** The service is normally already up
  (it starts at login); if not, the first `pnpm dev` to run starts it and the
  rest find it up. Stopping a project's `pnpm dev` leaves Mailpit running, so
  the projects still running keep their inbox. Stopping it is a deliberate,
  machine-wide `brew services stop mailpit`, never part of a script.
- **App port: one per project.** Each project has its own dev port, fixed in
  its `dev` script (`next dev --port 3001`) and in `BETTER_AUTH_URL`. Google's
  redirect URI is registered on that port, and the subject line names the
  project. With `--port` given, a busy port makes Next fail instead of moving
  to the next free one, where Google's redirect would no longer match.
- **Cookies: one prefix per project.** Cookies on `localhost` ignore the port,
  so `advanced.cookiePrefix` is the project's slug (see "Adapting").
- **Containers** send to `host.docker.internal:1025`. No compose file has a
  Mailpit service.
- **Production data: still the shared Mailpit.** Anything running on the
  machine is development, whatever data it runs on. A `dev:prod` script, or a
  rehearsal on a copy of production's database, sends to `127.0.0.1:1025`,
  tagged with the project like any other run, and never to SES: it sets the
  four SMTP variables itself, over whatever `.env.prod` holds. Reference
  section 2.

## Build order

Do these in order; each step is checkable before the next.

1. **Dependencies.** In the web app: `better-auth`, `nodemailer`,
   `@types/nodemailer` (dev). Google and Apple are built into Better Auth, and
   the Apple secret is signed with `node:crypto`; nothing else to add. On the
   machine, once for every project: `brew install mailpit && brew services
   start mailpit`; skip it if another project already did. Known-good:
   `better-auth ^1.7`, `nodemailer 10`, Next 16, `drizzle-orm ^0.45`. Add
   `"nodemailer"` (and the Postgres driver) to `serverExternalPackages` in
   `next.config.ts`, or the bundler will try to pack it.
2. **Env.** Add the block from the reference to `.env.example` and fill `.env`:
   `BETTER_AUTH_URL` (on the project's own port), `SMTP_HOST/PORT/USER/PASSWORD`,
   `EMAIL_FROM`, `ADMIN_EMAIL`. In development `SMTP_HOST=127.0.0.1`,
   `SMTP_PORT=1025`, user and password empty. `BETTER_AUTH_SECRET` is made by
   `vault capture` and written into `.env` by `vault run`, never printed
   (reference section 16). If the project keeps production values in
   `.env.prod` loaded with `env-cmd`, it must set all four SMTP variables, or
   they fall back to Mailpit's.
3. **Schema.** Add `schema/auth.ts` (five tables), export it from the schema
   index, generate and apply the migration with the project's normal commands.
4. **Email.** `lib/email/send.ts`: the pooled transporter, `adminEmails()`,
   `sendEmail()` with the console fallback and the development `X-Tags`
   header. Then the code message in the project's email layout (plain text and
   HTML, both): the code in the subject and large in the body, when it
   expires, ignore if not requested. No link.
5. **Server.** `lib/auth.ts` (the `betterAuth()` config), `lib/auth-apple.ts`,
   `lib/auth-client.ts`, `app/api/auth/[...all]/route.ts`, and `lib/admin.ts`
   with `getSession()` and `requireAdmin()`. `nextCookies()` stays last in the
   plugins list; it is what lets server actions set the session cookie.
6. **Pages.** `/login`, inside the app's own frame with its topbar: redirects
   to the panel when already signed in; the email step, then the code step;
   Google and Apple buttons under it when configured; `?error=` from a failed
   Google/Apple sign-in shows one line. The `(admin)/admin/layout.tsx` that
   calls `requireAdmin()` and is `force-dynamic`, and a sign-out button that
   calls `authClient.signOut()` then `router.push('/login'); router.refresh()`.
7. **Routing and headers.** Exclude `api`, `admin` and `login` from any locale
   middleware/proxy matcher. Add the `noindex` header for `/(admin|login)/:path*`.
8. **Scripts.** Root `package.json`: `"mail": "nc -z 127.0.0.1 1025 >/dev/null
   2>&1 || brew services start mailpit"` and `"dev": "pnpm mail; next dev
   --port <the project's port>"` (exact lines in the reference, section 2).
   Mailpit that has to be started by hand gets forgotten, and then the code
   goes nowhere; `pnpm dev` making sure the shared one is up is what keeps the
   local loop reliable. Moving a project off its own Mailpit: reference
   section 2.
9. **Google and Apple.** Prepare the redirect URIs and the env names, then ask
   the owner for the secrets with `vault ask` (reference section 16). Without
   them the page simply has no buttons, so steps 1 to 8 work on their own.
10. **Try it.** `pnpm dev`, open `/login`: the app's topbar is there. Enter an
    address from `ADMIN_EMAIL`, open `http://localhost:8025`, search
    `tag:<project>`, read the code in the subject, type it, land on `/admin`.
    Then an address not on the list: same code step on screen, nothing in
    Mailpit, any code is "Wrong code". With Google configured: "Continue with
    Google" as an admin lands on `/admin`; a Google account not on the list
    comes back to `/login` with the error line, and no `user` row is made.
    Apple only redirects to HTTPS, so try it on a deploy or over a Cloudflare
    tunnel. Then sign out and hit `/admin` directly: back to `/login`.
11. **Phone (optional).** Add the Tailscale switch from reference section 15
    when someone will test the panel on a phone. With it on and `pnpm dev`
    restarted, the phone opens `http://<tailscale ip>:<port>/login`, asks for a
    code and types the one from Mailpit.

## Adapting to the project

- **Cookie prefix and mail tag**: `advanced.cookiePrefix` and the `X-Tags`
  value are both the project's slug, so two of these apps on `localhost` do
  not share cookies and their mail is told apart in the shared inbox.
- **Where `db` comes from**: the reference imports `db` and the tables from a
  workspace package (`@project/db`). In a single-app repo they come from
  `@/lib/db` and `@/db/schema`; nothing else changes.
- **Single language**: drop the locale cookie lookup in `sendVerificationOTP`
  and the `useTranslations` calls in the form; hardcode the copy.
- **Not Next.js**: the server pieces (`betterAuth()` config, `sendEmail`,
  schema, the Apple secret) are framework-free. Only `nextCookies()`,
  `toNextJsHandler`, the `headers()`/`cookies()` calls and the pages are
  Next-specific (TanStack Start: `tanstackStartCookies()`, as Holapy does).
- **A native app too**: the same code endpoints work from it, Google and Apple
  post their id token to `/api/auth/sign-in/social`, and the session travels
  as a bearer token (`bearer()` plugin). Oleschul's `lib/auth.ts` and
  `lib/auth-apple.ts` show the extra audiences.
- **Another mail provider**: only `.env` changes. If a provider offers an HTTP
  API instead of SMTP, still prefer its SMTP endpoint; it keeps `send.ts`
  untouched and Mailpit exercising the same code path as production.

## What not to do

- No passwords: no `emailAndPassword`, no password column filled, no "set a
  password" for an agent or a test. Agents use the agent-sessions skill.
- No magic links as the sign-in method, and no link in the code email.
- No bare form: the sign-in page is the app's own, with its topbar and styles.
- No other OAuth provider, passkey, admin role column or sign-up page unless the
  user asks for public accounts, and then question whether this recipe still
  fits.
- Do not gate the panel only in the layout, or only in a proxy/middleware.
  Every action, every page, itself.
- Do not read the admin list once at startup into a constant; read
  `process.env.ADMIN_EMAIL` on every call so a config change takes effect
  without a deploy of the code.
- Do not let the form say whether an address is an admin. The same code step,
  and "Wrong code" for any code, either way.
- Do not store the code in plain text; `storeOTP: 'hashed'` is there for a
  reason.
- Do not paste, print, `cat` or base64 a client secret or a `.p8`, and do not
  ask anyone to. The owner creates them and hands them over through `vault
  ask`; they are used through `vault run`.
- Do not run Better Auth's `generate`/`migrate` CLI. The tables belong to the
  project's schema and its migrations.
- Do not give a project its own Mailpit, ever: not in `pnpm dev`, not in a
  compose file, not for a run on production data, not on ports nobody else
  uses. There is no exception. Do not stop the shared one from a script either.
- Do not let a run on this machine send through SES, even one that loads
  `.env.prod`. Its mail goes to the shared Mailpit.
