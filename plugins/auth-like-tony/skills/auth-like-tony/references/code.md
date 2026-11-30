# The code

From working projects on Next.js 16, Drizzle on Postgres, next-intl and a pnpm
monorepo (the admin panels of Jajotopa and Holapy, the Google and Apple pieces
of Oleschul and Pasapy). `@project/db` stands for wherever the project keeps
`db` and its schema; `project` is the cookie prefix and the product name in
copy. Keep the comments.

Contents:

1. `.env.example` block
2. The shared Mailpit: setup, scripts, containers, runs on production data
3. `next.config.ts` bits
4. `packages/db/src/schema/auth.ts`
5. `lib/email/send.ts`
6. The code email
7. `lib/auth.ts`
8. `lib/auth-apple.ts` and `lib/auth-client.ts`
9. `app/api/auth/[...all]/route.ts`
10. `lib/admin.ts`
11. Login page and form
12. Admin layout and sign-out
13. Proxy matcher and headers
14. Using `requireAdmin()` in an action
15. Signing in from a phone over Tailscale (development)
16. Google, Apple and the vault

---

## 1. `.env.example` block

```sh
# --- Better Auth (admin sign-in: a code by email, Google, Apple) -------------
# Made by `vault capture` and written here by `vault run`, never printed (section 16).
BETTER_AUTH_SECRET=
# On this project's own port, the one its `dev` script passes to `next dev --port`.
BETTER_AUTH_URL=http://localhost:3000
# The admins, separated by commas. Only these addresses can sign in, by any method.
ADMIN_EMAIL=

# Google: a "Web application" OAuth client, redirect URI
# <BETTER_AUTH_URL>/api/auth/callback/google. Both, or no Google button.
# The secret is written here by `vault ask` (section 16).
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
# Apple: a Services ID (return URL https://<host>/api/auth/callback/apple, HTTPS
# only), the team, and a key with Sign in with Apple. The .p8 is written here by
# `vault ask` as base64 (section 16). All four, or no Apple button.
APPLE_CLIENT_ID=
APPLE_TEAM_ID=
APPLE_KEY_ID=
APPLE_PRIVATE_KEY=

# --- Email ------------------------------------------------------------------
# Development sends to the machine's shared Mailpit, a background service every
# project uses (`pnpm dev` starts it if it is down). Inbox at http://localhost:8025,
# where `tag:project` shows only this project's mail. It needs no user or password.
# From a container, SMTP_HOST=host.docker.internal. Production is AWS SES over
# SMTP: .env.prod must set all four, or it falls back to Mailpit's values here.
# With SMTP_HOST empty, emails are printed to the server console instead.
SMTP_HOST=127.0.0.1
SMTP_PORT=1025
SMTP_USER=
SMTP_PASSWORD=
EMAIL_FROM="Project <hola@project.com>"
```

Production (`.env.prod`, or the host's project settings): `BETTER_AUTH_URL` is
the public origin, `SMTP_HOST=email-smtp.<region>.amazonaws.com`, `SMTP_PORT=587`,
user and password are the SES SMTP credentials (not the IAM keys), and
`EMAIL_FROM` is a verified identity. Google's production redirect URI is
registered on the same client as development's (or on a client of its own).
Secrets reach the host through `vault run` (section 16).

## 2. The shared Mailpit

One Mailpit serves every project on the machine. Once per machine, not per
project:

```sh
brew install mailpit
brew services start mailpit   # now, at every login, and again if it dies
```

SMTP is then on port 1025 and the inbox on `http://localhost:8025`; projects
send to `127.0.0.1:1025`. Homebrew's service runs Mailpit with its defaults,
which listen on every interface, not only `127.0.0.1`, and keep the latest 500
messages across all projects. Mention both commands in the README next to
`pnpm dev`.

Root `package.json`:

```json
{
  "scripts": {
    "dev": "pnpm mail; turbo run dev",
    "mail": "nc -z 127.0.0.1 1025 >/dev/null 2>&1 || brew services start mailpit"
  }
}
```

Single app, no turbo: `"dev": "pnpm mail; next dev --port 3000"`, with the
project's own port (the one in `BETTER_AUTH_URL`). In a turbo monorepo the
port goes in the web app's own `dev` script.

- `pnpm mail` only ever starts the service, and only when nothing answers on
  1025. Nothing in a project stops it, so when one project's `pnpm dev` exits,
  the others keep their inbox. Two projects starting at once both run `brew
  services start`; the second is told it is already started and carries on.
- `;` rather than `&&`: on a machine without Homebrew or Mailpit the app still
  starts, and `brew`'s error at the top of the output says why mail fails.
- No `concurrently` for mail: Mailpit is not a child of `pnpm dev`, so it is
  not killed with it.

**Containers.** A service running in Docker sends to the same Mailpit, with
`SMTP_HOST=host.docker.internal` and `SMTP_PORT=1025` in its environment
(OrbStack and Docker Desktop both resolve that name to the Mac). No compose
file has a Mailpit service: one would fight the shared Mailpit for port 1025,
or split the mail into a second inbox.

**Moving a project off its own Mailpit.** Take `mailpit` out of `dev`, and
`concurrently` too if Mailpit was its only reason. Point `SMTP_HOST` and
`SMTP_PORT` at `127.0.0.1:1025` wherever the project had ports of its own
(`.env`, `.env.example`, dev scripts). Delete any Mailpit service from compose.
Add the tag (section 5), and give the app its own port if it was on Next's
default.

**Runs on production data.** Anything running on this machine is development,
whatever database it points at: `dev:prod`, a rehearsal on a copy of
production, a one-off script. All of it sends to the shared Mailpit, tagged
with the project's slug, and none of it sends through SES. No project starts a
Mailpit of its own for it, on other ports or anywhere else.

`.env.prod` holds the SES credentials, so a script that loads it sets the four
SMTP variables back to the shared Mailpit itself. Jajotopa's `dev:prod` does it
in an env file for `env-cmd`:

```json
"dev:prod": "pnpm mail; env-cmd -f scripts/dev-prod-env.mjs -- next dev --port 3000"
```

```js
const env = {
  ...prod, // .env.prod, parsed
  // The machine's shared Mailpit instead of SES, so real addresses from the production
  // database never get mail. Inbox at http://localhost:8025, filter `tag:project`.
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1025',
  SMTP_USER: '',
  SMTP_PASSWORD: '',
  // ...and local values for every other way out: webhooks, push, WhatsApp, ad conversions.
}

export default env
```

Without a script file, the same values go in front of `env-cmd --no-override -f
.env.prod`, which then leaves them alone (Holapy's `dev:prod`). Either way it
runs `pnpm mail` like `dev` does, and `next dev` sets `NODE_ENV=development`,
so the mail carries the tag.

## 3. `next.config.ts` bits

```ts
const nextConfig: NextConfig = {
  serverExternalPackages: ['postgres', 'nodemailer'],
  async headers() {
    return [
      {
        source: '/(admin|login)/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
    ]
  },
}
```

## 4. `schema/auth.ts`

Drizzle with `casing: 'snake_case'` in both `drizzle.config.ts` and
`drizzle()`; column names are written in camelCase and stored in snake_case.
Better Auth's drizzle adapter maps its models to these exports by key
(`user`, `session`, `account`, `verification`, `rateLimit`).

```ts
import { bigint, boolean, index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'

/**
 * Better Auth's tables. Its adapter reads and writes these by name, so the
 * shape follows what Better Auth expects. Every user is an admin: there is
 * no public sign-up.
 */

export const user = pgTable('user', {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})

export const session = pgTable(
  'session',
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    token: text().notNull().unique(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ipAddress: text(),
    userAgent: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index('session_user_id_idx').on(t.userId)],
)

export const account = pgTable(
  'account',
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accountId: text().notNull(),
    providerId: text().notNull(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    // Better Auth's column, kept so the shape matches. Always empty: no passwords.
    password: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index('account_user_id_idx').on(t.userId)],
)

export const verification = pgTable(
  'verification',
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index('verification_identifier_idx').on(t.identifier)],
)

/**
 * Counts login attempts. Kept in the database because on serverless every
 * function instance has its own memory, and a counter there would not count.
 */
export const rateLimit = pgTable('rate_limit', {
  id: text().primaryKey(),
  key: text().notNull().unique(),
  count: integer().notNull(),
  lastRequest: bigint({ mode: 'number' }).notNull(),
})
```

Export it from the schema index (`export * from './auth'`), then the project's
`db:generate` and `db:migrate`.

## 5. `lib/email/send.ts`

```ts
import nodemailer, { type Transporter } from 'nodemailer'

export type Email = {
  to: string
  subject: string
  html: string
  text: string
  replyTo?: string
  headers?: Record<string, string>
}

const globalForMail = globalThis as unknown as { __projectMail?: Transporter }

/**
 * Development mail lands in the Mailpit every project on this machine shares,
 * so it is tagged to let the inbox be filtered to this project (`tag:project`).
 * Development only: an unset NODE_ENV sends no tag either, so production mail
 * never carries it.
 */
const devHeaders = process.env.NODE_ENV === 'development' ? { 'X-Tags': 'project' } : undefined

/**
 * AWS SES over SMTP in production, the machine's shared Mailpit in development
 * (no user or password). Null when there is no SMTP_HOST.
 */
function transporter(): Transporter | null {
  const { SMTP_HOST, SMTP_USER, SMTP_PASSWORD } = process.env
  if (!SMTP_HOST) return null

  const port = Number(process.env.SMTP_PORT ?? 587)
  return (globalForMail.__projectMail ??= nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: SMTP_USER && SMTP_PASSWORD ? { user: SMTP_USER, pass: SMTP_PASSWORD } : undefined,
    pool: true,
    maxConnections: 3,
    // SES allows a fixed number of messages a second. Stay well under it.
    rateLimit: 10,
  }))
}

/** ADMIN_EMAIL, which may list several addresses separated by commas. */
export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAIL ?? '')
    .split(',')
    .map((email) => email.trim().replace(/^"|"$/g, '').toLowerCase())
    .filter(Boolean)
}

/** Where notices go: every admin, as one address line. */
export function adminEmail(): string | null {
  return adminEmails().join(', ') || null
}

/** Sends, or prints to the console when there is no SMTP to send through. */
export async function sendEmail(email: Email): Promise<void> {
  const from = process.env.EMAIL_FROM ?? 'Project <hola@project.com>'
  const transport = transporter()

  if (!transport) {
    console.info(
      `\n[email, not sent: SMTP is not configured]\nTo: ${email.to}\nSubject: ${email.subject}\n\n${email.text}\n`,
    )
    return
  }

  await transport.sendMail({ from, ...email, headers: { ...email.headers, ...devHeaders } })
}
```

The transporter is kept on `globalThis` so hot reloads in development do not
open a new SMTP pool each time.

The tag's value is the project's slug, the same as the cookie prefix. It is
keyed on `NODE_ENV === 'development'`, not `!== 'production'`: `next dev` sets
it, while a process started without it (a worker, a one-off script) sends no
tag rather than risk tagging production mail. A worker run in development
gets the tag by setting `NODE_ENV=development` in its dev script.

## 6. The code email

Whatever the project's email layout is (here, small helpers in
`lib/email/layout.ts` that build table-based HTML with inline styles: `layout`,
`heading`, `paragraph`, `codeBlock`, `small`), the message is:

```ts
export function signInCodeEmail(to: string, code: string, locale: Locale): Email {
  const c = copy[locale]
  return {
    to,
    // The code in the subject too: the inbox list alone is enough to read it.
    subject: `${c.codeSubject}: ${code}`,  // "Your Project code: 123456"
    text: `${c.codeTitle}\n\n${code}\n\n${c.codeFooter}`,
    html: layout({
      locale,
      preview: `${c.codeSubject}: ${code}`,
      homeUrl: siteUrl,
      body: heading(c.codeTitle) + codeBlock(code),
      footer: small(c.codeFooter),
    }),
  }
}
```

`codeBlock()` draws the digits large, monospace and letter-spaced, as text (never
an image), so they can be copied and a phone offers them above the keyboard.

Copy, es / en:

- Subject: "Tu código de Project" / "Your Project code" (then `: 123456`)
- Title: "Tu código para entrar" / "Your sign-in code"
- Footer: "Vence en 10 minutos. Si no lo pediste, ignorá este correo." / "Expires in 10 minutes. If you did not ask for it, ignore this email."

Always give both `text` and `html`. Escape everything interpolated into HTML.
No link and no button: the code is typed on the device that asked for it.

## 7. `lib/auth.ts`

```ts
import { account, db, rateLimit, session, user, verification } from '@project/db'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { nextCookies } from 'better-auth/next-js'
import { emailOTP } from 'better-auth/plugins'
import { appleProvider } from '@/lib/auth-apple'
import { signInCodeEmail } from '@/lib/email/messages'
import { adminEmails, sendEmail } from '@/lib/email/send'
import { siteUrl } from '@/lib/env'

/** How long a sign-in code works, in minutes, and how many wrong tries spend it. */
export const CODE_MINUTES = 10
const CODE_ATTEMPTS = 3

/** The addresses in ADMIN_EMAIL are the admins. Nobody else can sign in. */
export function isAdminEmail(email: string): boolean {
  return adminEmails().includes(email.trim().toLowerCase())
}

const apple = appleProvider()

/** Which of Google and Apple the login page draws a button for. */
export function signInProviders(): { google: boolean; apple: boolean } {
  return {
    google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    apple: Boolean(apple),
  }
}

/**
 * The admin login: a six-digit code by email, Google or Apple. No passwords and
 * no links. An address in ADMIN_EMAIL gets its account on its first sign-in,
 * by any of the three. Any other address is answered the same way and sent
 * nothing; a Google or Apple account outside the list is refused by the hook.
 */
export const auth = betterAuth({
  appName: 'Project',
  baseURL: process.env.BETTER_AUTH_URL ?? siteUrl,
  secret: process.env.BETTER_AUTH_SECRET,
  // Apple answers the sign-in with a form POST from its own origin.
  trustedOrigins: apple ? ['https://appleid.apple.com'] : [],
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema: { user, session, account, verification, rateLimit },
  }),
  session: {
    expiresIn: 60 * 60 * 24 * 14,
    updateAge: 60 * 60 * 24,
  },
  socialProviders: {
    ...(signInProviders().google && {
      google: {
        clientId: process.env.GOOGLE_CLIENT_ID ?? '',
        clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
        prompt: 'select_account' as const,
      },
    }),
    // Passed as is, not spread: its clientSecret is a getter that re-signs itself.
    ...(apple && { apple }),
  },
  account: {
    // The same address is the same admin whichever way they come in. Google and
    // Apple only hand out verified addresses.
    accountLinking: { enabled: true, trustedProviders: ['google', 'apple'] },
  },
  databaseHooks: {
    user: {
      create: {
        // A second lock behind the one in sendVerificationOTP, and the only one
        // in front of Google and Apple.
        before: async (data) => (isAdminEmail(data.email) ? { data } : false),
      },
    },
  },
  rateLimit: {
    enabled: process.env.NODE_ENV === 'production',
    storage: 'database',
    window: 60,
    max: 60,
    customRules: {
      '/email-otp/send-verification-otp': { window: 300, max: 5 },
      '/sign-in/email-otp': { window: 300, max: 10 },
      '/sign-in/social': { window: 300, max: 10 },
    },
  },
  advanced: {
    cookiePrefix: 'project',
  },
  plugins: [
    emailOTP({
      otpLength: 6,
      expiresIn: CODE_MINUTES * 60,
      allowedAttempts: CODE_ATTEMPTS,
      storeOTP: 'hashed',
      sendVerificationOTP: async ({ email, otp, type }) => {
        // Only signing in: there are no passwords to reset, and the code itself
        // verifies the address. Nothing to an address off the list; the page
        // shows the same code step either way.
        if (type !== 'sign-in' || !isAdminEmail(email)) return
        await sendEmail(signInCodeEmail(email, otp, 'es'))
      },
    }),
    // Must stay last: it lets server actions set the session cookie.
    nextCookies(),
  ],
})

export type Session = typeof auth.$Infer.Session
```

Bilingual panel: the locale comes from the panel's cookie, read inside
`sendVerificationOTP`, so the email matches the language of the login page:

```ts
const chosen = (await cookies()).get(ADMIN_LOCALE_COOKIE)?.value
await sendEmail(signInCodeEmail(email, otp, isLocale(chosen) ? chosen : DEFAULT_LOCALE))
```

`siteUrl` is `NEXT_PUBLIC_SITE_URL`, falling back to the host's production URL
variable and then `http://localhost:3000`, never with a trailing slash.

Better Auth (1.7) answers `/email-otp/send-verification-otp` with `{ success:
true }` whatever `sendVerificationOTP` does, and keeps a hashed code for every
address it was asked for, sent or not, so `/sign-in/email-otp` answers a wrong
code with `INVALID_OTP` (then `TOO_MANY_ATTEMPTS`) for admins and anyone else
alike.

## 8. `lib/auth-apple.ts` and `lib/auth-client.ts`

Apple's client secret is a JWT signed with the `.p8` key, valid six months at
most. Signed here from the key, it never needs renewing by hand (Oleschul's and
Pasapy's `lib/auth-apple.ts`, without their iPhone audiences):

```ts
import { createPrivateKey, sign } from 'node:crypto'

/**
 * Sign in with Apple on the web: a Services ID whose return URL is
 * `<BETTER_AUTH_URL>/api/auth/callback/apple` (HTTPS only), and a key with Sign
 * in with Apple that signs the client secret. All four settings or none;
 * without them there is no Apple button.
 */
type AppleWeb = { clientId: string; teamId: string; keyId: string; privateKey: string }

/**
 * The .p8 as PEM. The vault writes a file item into .env as its base64
 * (section 16); a PEM with its line breaks written as \n works too.
 */
function pem(value: string): string {
  const text = value.includes('-----BEGIN') ? value : Buffer.from(value, 'base64').toString('utf8')
  return text.replace(/\\n/g, '\n')
}

function appleFromEnv(): AppleWeb | null {
  const { APPLE_CLIENT_ID: clientId, APPLE_TEAM_ID: teamId, APPLE_KEY_ID: keyId, APPLE_PRIVATE_KEY: key } =
    process.env
  if (!clientId || !teamId || !keyId || !key) return null
  return { clientId, teamId, keyId, privateKey: pem(key) }
}

/** Apple takes a secret six months old at most; this one is made again a month before it ends. */
const SECRET_DAYS = 150
const REMAKE_AFTER_DAYS = 120

const b64url = (value: Buffer | string) => Buffer.from(value).toString('base64url')

function appleClientSecret(web: AppleWeb, now = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: 'ES256', kid: web.keyId, typ: 'JWT' }))
  const claims = b64url(
    JSON.stringify({
      iss: web.teamId,
      iat: now,
      exp: now + SECRET_DAYS * 86400,
      aud: 'https://appleid.apple.com',
      sub: web.clientId,
    }),
  )
  const signature = sign('sha256', Buffer.from(`${header}.${claims}`), {
    key: createPrivateKey(web.privateKey),
    dsaEncoding: 'ieee-p1363',
  })
  return `${header}.${claims}.${b64url(signature)}`
}

/** Better Auth's Apple provider, or null when the settings are missing. */
export function appleProvider(web: AppleWeb | null = appleFromEnv()) {
  if (!web) return null
  let secret = ''
  let madeAt = 0
  return {
    clientId: web.clientId,
    get clientSecret() {
      if (Date.now() - madeAt > REMAKE_AFTER_DAYS * 86400_000) {
        secret = appleClientSecret(web)
        madeAt = Date.now()
      }
      return secret
    },
  }
}
```

`lib/auth-client.ts`:

```ts
import { emailOTPClient } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/react'

export const authClient = createAuthClient({ plugins: [emailOTPClient()] })
```

## 9. `app/api/auth/[...all]/route.ts`

```ts
import { toNextJsHandler } from 'better-auth/next-js'
import { auth } from '@/lib/auth'

export const { GET, POST } = toNextJsHandler(auth)
```

## 10. `lib/admin.ts`

```ts
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { type Session, auth, isAdminEmail } from './auth'

/**
 * The session, only while its address is still in ADMIN_EMAIL, whether it
 * came from a code, Google or Apple: taking an address out of the list signs
 * that person out on their next request.
 */
export const getSession = cache(async (): Promise<Session | null> => {
  const session = await auth.api.getSession({ headers: await headers() })
  return session && isAdminEmail(session.user.email) ? session : null
})

/**
 * For pages: sends anyone without a session to the login. Every admin page
 * and every admin action calls this itself. The layout's check is not
 * enough, because an action can be called without rendering any layout.
 */
export async function requireAdmin(): Promise<Session> {
  const session = await getSession()
  if (!session) redirect('/login')
  return session
}
```

`cache()` makes one `getSession()` per request however many pages, layouts
and components call it.

An agent that has to see the panel gets an hour's session from the
agent-sessions skill, which plugs into this function; it never gets a
password or a code.

## 11. Login page and form

The page is the app's own: the same topbar (logo, language switch) and styles
as the rest of the app, the form in a card. Never a bare form on a blank page.

`app/(admin)/login/page.tsx`:

```tsx
import { redirect } from 'next/navigation'
import { SignInMethods } from '@/components/admin/sign-in-methods'
import { AuthFrame } from '@/components/admin/auth-frame'   // the app's topbar + a centred card
import { getSession } from '@/lib/admin'
import { signInProviders } from '@/lib/auth'

// Google or Apple come back here with ?error= when the sign-in failed or the
// account is not on the list.
type Props = { searchParams: Promise<{ error?: string }> }

export default async function LoginPage({ searchParams }: Props) {
  if (await getSession()) redirect('/admin')
  const { error } = await searchParams
  return (
    <AuthFrame title="Sign in">
      <SignInMethods providers={signInProviders()} failed={Boolean(error)} />
    </AuthFrame>
  )
}
```

`components/admin/sign-in-methods.tsx` (react-hook-form + zod, as the rest of
the project's forms; Oleschul's and Pasapy's `sign-in-methods.tsx` are the
styled originals; swap the strings for `t(...)` in a bilingual app):

```tsx
'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { authClient } from '@/lib/auth-client'

const emailSchema = z.object({ email: z.string().trim().toLowerCase().min(1, 'required').pipe(z.email('email')) })
const codeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, 'code') })

const TOO_MANY = 'Too many attempts. Wait a few minutes.'

type Props = { providers: { google: boolean; apple: boolean }; failed?: boolean }

/** A six-digit code by email, then Google and Apple when configured. No passwords, no links. */
export function SignInMethods({ providers, failed = false }: Props) {
  const router = useRouter()
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(failed ? 'Sign-in failed. Try again.' : null)

  // Same answer whether the address is an admin or not.
  const sendCode = async (email: string) => {
    setProblem(null)
    const { error } = await authClient.emailOtp.sendVerificationOtp({ email, type: 'sign-in' })
    if (error) setProblem(error.status === 429 ? TOO_MANY : 'Could not send the code. Try again.')
    return !error
  }

  const social = async (provider: 'google' | 'apple') => {
    setProblem(null)
    const { error } = await authClient.signIn.social({ provider, callbackURL: '/admin', errorCallbackURL: '/login' })
    if (error) setProblem(error.status === 429 ? TOO_MANY : 'Sign-in failed. Try again.')
  }

  return (
    <div>
      {sentTo ? (
        <CodeStep
          email={sentTo}
          problem={problem}
          onProblem={setProblem}
          onResend={() => sendCode(sentTo)}
          onBack={() => setSentTo(null)}
          onDone={() => {
            router.push('/admin')
            router.refresh()
          }}
        />
      ) : (
        <EmailStep problem={problem} onSend={async (email) => (await sendCode(email)) && setSentTo(email)} />
      )}
      {!sentTo && (providers.google || providers.apple) && (
        <>
          <p aria-hidden>or</p>
          {providers.google && (
            <button type="button" onClick={() => social('google')}>
              <GoogleMark /> Continue with Google
            </button>
          )}
          {providers.apple && (
            <button type="button" onClick={() => social('apple')}>
              <AppleMark /> Continue with Apple
            </button>
          )}
        </>
      )}
    </div>
  )
}

function EmailStep({ problem, onSend }: { problem: string | null; onSend: (email: string) => Promise<unknown> }) {
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof emailSchema>>({ resolver: zodResolver(emailSchema), defaultValues: { email: '' } })

  return (
    <form noValidate onSubmit={handleSubmit(({ email }) => onSend(email))}>
      <label>
        Email
        <input type="email" autoComplete="email" autoCapitalize="none" autoFocus {...register('email')} />
      </label>
      {errors.email && <p role="alert">{errors.email.message}</p>}
      {problem && <p role="alert">{problem}</p>}
      <button type="submit" disabled={isSubmitting}>
        {isSubmitting ? 'Sending' : 'Send code'}
      </button>
    </form>
  )
}

type CodeStepProps = {
  email: string
  problem: string | null
  onProblem: (problem: string | null) => void
  onResend: () => Promise<boolean>
  onBack: () => void
  onDone: () => void
}

function CodeStep({ email, problem, onProblem, onResend, onBack, onDone }: CodeStepProps) {
  const [done, setDone] = useState(false)
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof codeSchema>>({ resolver: zodResolver(codeSchema), defaultValues: { code: '' } })

  return (
    <form
      noValidate
      onSubmit={handleSubmit(async ({ code }) => {
        onProblem(null)
        const { error } = await authClient.signIn.emailOtp({ email, otp: code })
        if (error) {
          setValue('code', '')
          onProblem(
            error.status === 429
              ? TOO_MANY
              : error.code === 'OTP_EXPIRED' || error.code === 'TOO_MANY_ATTEMPTS'
                ? 'Code expired. Ask for a new one.'
                : 'Wrong code.',
          )
          return
        }
        setDone(true)
        onDone()
      })}
    >
      <p role="status">
        If <strong>{email}</strong> is a panel account, we sent it a 6-digit code.
      </p>
      <label>
        Code
        <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus {...register('code')} />
      </label>
      {errors.code && <p role="alert">{errors.code.message}</p>}
      {problem && <p role="alert">{problem}</p>}
      <button type="submit" disabled={isSubmitting || done}>
        {isSubmitting || done ? 'Signing in' : 'Sign in'}
      </button>
      <button type="button" onClick={onResend}>Send again</button>
      <button type="button" onClick={onBack}>Use another email</button>
    </form>
  )
}
```

`GoogleMark` and `AppleMark` are the two logos as inline SVG (Oleschul's
`sign-in-methods.tsx` has both): Google's "G" in its four colours, Apple's in
the text colour, as their brand guidelines ask. Style the code input large,
monospace and letter-spaced.

Copy, es (voseo) / en, labels only:

- "Correo" / "Email"; "Enviarme un código" / "Send code"; "Enviando" / "Sending"
- "Si <strong>{email}</strong> es una cuenta del panel, le enviamos un código de 6 números." / "If <strong>{email}</strong> is a panel account, we sent it a 6-digit code."
- "Código" / "Code"; "Entrar" / "Sign in"; "Entrando" / "Signing in"
- "Reenviar" / "Send again"; "Usar otro correo" / "Use another email"
- "o" / "or"; "Continuar con Google" / "Continue with Google"; "Continuar con Apple" / "Continue with Apple"
- "Código incorrecto." / "Wrong code."; "El código venció. Pedí uno nuevo." / "Code expired. Ask for a new one."
- "Demasiados intentos. Esperá unos minutos." / "Too many attempts. Wait a few minutes."
- "No pudimos enviar el código. Probá de nuevo." / "Could not send the code. Try again."
- "No pudimos iniciar sesión. Probá de nuevo." / "Sign-in failed. Try again."

## 12. Admin layout and sign-out

`app/(admin)/admin/layout.tsx`:

```tsx
import type { ReactNode } from 'react'
import { AdminShell } from '@/components/admin/shell'
import { requireAdmin } from '@/lib/admin'

export const dynamic = 'force-dynamic'

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await requireAdmin()
  return <AdminShell userName={session.user.name || session.user.email}>{children}</AdminShell>
}
```

Sign-out, in a client component in the shell:

```tsx
<button
  type="button"
  onClick={async () => {
    await authClient.signOut()
    router.push('/login')
    router.refresh()
  }}
>
  Sign out
</button>
```

## 13. Proxy matcher and headers

If the site has locale routing (next-intl), keep the panel out of it.
`proxy.ts` (Next 16; `middleware.ts` before):

```ts
export const config = {
  // The public site only. The admin panel, the API and files have no locale.
  matcher: '/((?!api|admin|login|_next|_vercel|.*\\..*).*)',
}
```

The `noindex` header is in section 3.

## 14. Using `requireAdmin()` in an action

Every exported server action in the admin's actions file starts the same way,
before validating input:

```ts
'use server'

export async function deleteItem(itemId: string): Promise<void> {
  await requireAdmin()
  if (!id.safeParse(itemId).success) return
  await db.delete(items).where(eq(items.id, itemId))
  redirect('/admin/items')
}
```

A quick audit: `grep -L requireAdmin` over the admin pages and `grep -c
requireAdmin` against `grep -c "^export async function"` in the actions file
should match.

## 15. Signing in from a phone over Tailscale (development)

The email code needs no link: the phone opens the login page, asks for a code,
and the code is read in Mailpit (in the subject, on the computer) and typed on
the phone. What a phone on the tailnet still needs, with one switch in `.env`:

- Better Auth checks the `Origin` of its requests against `baseURL` and
  `trustedOrigins`, so `baseURL` moves to the Tailscale address. `localhost`
  stays trusted, or signing out on the computer fails.
- Next 16 blocks the dev server's scripts and HMR for any host but `localhost`,
  so without `allowedDevOrigins` the page loads on the phone but never hydrates:
  the form does nothing.

`.env.example`:

```sh
# Development only: open the dev server from your phone over Tailscale. When on,
# Better Auth uses http://TAILSCALE_IP:<BETTER_AUTH_URL's port> instead of
# localhost; localhost keeps working on the computer. `tailscale ip -4` prints
# the address.
TAILSCALE_ENABLED=false
TAILSCALE_IP=
```

`lib/auth.ts`, replacing the `baseURL` and `trustedOrigins` lines of section 7:

```ts
/** The origin as written in .env: the computer's own, usually localhost. */
const localUrl = process.env.BETTER_AUTH_URL ?? siteUrl

/**
 * Development on a phone over Tailscale: with TAILSCALE_ENABLED on, Better
 * Auth answers on TAILSCALE_IP (same port) instead of localhost, which the
 * phone cannot reach.
 */
function tailscaleUrl(): string | null {
  if (process.env.TAILSCALE_ENABLED !== 'true') return null
  const ip = process.env.TAILSCALE_IP
  if (!ip) throw new Error('TAILSCALE_ENABLED is on but TAILSCALE_IP is empty. Check .env')
  const url = new URL(localUrl)
  url.hostname = ip
  return url.origin
}

const tailscale = tailscaleUrl()

export const auth = betterAuth({
  baseURL: tailscale ?? localUrl,
  trustedOrigins: [
    // localhost stays trusted, so signing out on the computer still passes the origin check.
    ...(tailscale ? [localUrl] : []),
    // Apple answers the sign-in with a form POST from its own origin.
    ...(apple ? ['https://appleid.apple.com'] : []),
  ],
  // ...the rest of section 7
})
```

`next.config.ts`:

```ts
const nextConfig: NextConfig = {
  // Next blocks the dev server's scripts for hosts other than localhost; this lets
  // a phone on the tailnet load them (see TAILSCALE_ENABLED). Dev only.
  allowedDevOrigins: process.env.TAILSCALE_IP ? [process.env.TAILSCALE_IP] : [],
}
```

Google and Apple over Tailscale:

- Both redirect only to a URI registered with them. Google takes plain
  `http` and IP addresses for `localhost` alone; Apple takes HTTPS on a domain
  only, never `localhost`. So on `http://<tailscale ip>:<port>` their buttons
  end in a redirect error: on the phone, sign in with the code.
- To try Google or Apple from a phone (or Apple at all) in development, give
  the dev server an HTTPS name (a Cloudflare tunnel), set `BETTER_AUTH_URL` to
  it, add the host to `allowedDevOrigins`, and register
  `https://<name>/api/auth/callback/google` on the Google client and
  `https://<name>/api/auth/callback/apple` on the Services ID. The owner does
  the registering in the consoles if the agent cannot.

Notes:

- If the project validates its env in one module (zod), do the swap there
  instead, with `TAILSCALE_ENABLED: z.stringbool().default(false)`, and
  overwrite the app's URL variable itself, keeping the original in a second
  field for `trustedOrigins`. That is how Jajotopa does it (`env/server.ts`).
- `next dev` loads `.env.local` and fills in any variable not already set. So a
  `dev:prod` script that loads `.env.prod` through `env-cmd` still picks up
  `TAILSCALE_*` from `.env.local`, and the switch works there too (on whatever
  port that script uses). Its email still goes to the shared Mailpit, never SES
  (section 2).

## 16. Google, Apple and the vault

Secrets are the owner's to create and the kururu vault's to keep. An agent
prepares everything around them, asks with `vault ask` saying exactly where
the secret is, and uses them through `vault run`. It never reads, prints,
pastes, base64s or copies one, and never asks anyone to paste one into a chat.
Client ids, the team id, the key id and the Services ID are not secrets; they
go in `.env` and `.env.example`'s comments as usual.

**Google.** In Google Cloud Console (APIs & Services → Credentials), an OAuth
client of type "Web application" named after the project, with the
authorized redirect URIs `http://localhost:<port>/api/auth/callback/google`
and `https://<production host>/api/auth/callback/google`, and the consent
screen's app name and logo. `GOOGLE_CLIENT_ID` goes in `.env`. The secret:

```sh
vault ask --title "Google sign-in for Project" \
  --reason "Google Cloud Console → APIs & Services → Credentials → OAuth client \"Project web\" → Client secret." \
  --field "Client secret" --name project/google-client-secret --env ~/path/to/project/.env:GOOGLE_CLIENT_SECRET
```

**Apple.** In the Apple Developer account (Certificates, IDs & Profiles): the
App ID with Sign in with Apple; a Services ID (`APPLE_CLIENT_ID`, say
`com.project.web`) with the domain and the return URL
`https://<production host>/api/auth/callback/apple`; a key with Sign in with
Apple (`APPLE_KEY_ID`). `APPLE_TEAM_ID` is the account's team. The key's `.p8`
downloads once, so it goes straight to the vault as a file:

```sh
vault ask --title "Sign in with Apple key for Project" \
  --reason "developer.apple.com → Keys → the Sign in with Apple key: drop its AuthKey_<KEY_ID>.p8 here." \
  --file-field "Key (.p8)" --name project/apple-signin-key --accept .p8 \
  --env ~/path/to/project/.env:APPLE_PRIVATE_KEY
```

With `--env`, the vault writes the file's base64 to the variable, which
`pem()` in `lib/auth-apple.ts` reads. Nobody makes an `APPLE_CLIENT_SECRET`:
the app signs it from the key (section 8).

**`BETTER_AUTH_SECRET`** is made by a command, so it goes through `vault
capture`, then into `.env` without being shown (remove the empty
`BETTER_AUTH_SECRET=` line first):

```sh
vault capture project/better-auth-secret -- openssl rand -base64 32
vault run --secret project/better-auth-secret=V -- sh -c 'printf "BETTER_AUTH_SECRET=%s\n" "$V" >> .env'
```

Production uses a secret of its own (`project/better-auth-secret-prod`).

**Production.** The host's settings get the same names from the vault, piped
into the host's CLI so no value is on a screen or in a transcript:

```sh
vault run --secret project/google-client-secret=V -- sh -c 'printf %s "$V" | vercel env add GOOGLE_CLIENT_SECRET production'
vault run --secret project/apple-signin-key=V -- sh -c 'printf %s "$V" | vercel env add APPLE_PRIVATE_KEY production'
```

A host with no CLI for its settings (Dokploy's panel) gets them from the
owner: ask, and say which variables and where.
