# Roastruth

Roastruth is an anonymous Q&A platform in Arabic and English. People send anonymous messages through a personal link, and the owner answers privately or publishes the question and answer on a public profile.

**Live site:** [roastruth.com](https://roastruth.com)

## Features

- **Message links.** Every account has a plain link, `roastruth.com/username`, and can switch to a custom one, `roastruth.com/username~ending`. Only the active link receives messages.
- **Inbox and replies.** Search, filters, unread counts and archive, with one editable reply per message that stays private or goes public. Public answers can continue as follow-up threads.
- **Link visits.** A private list of when each link was opened and a coarse source, without identifying visitors.
- **Public profiles.** Opt-in pages with an avatar, cover, bio, social links and published answers, plus a short link at `/u/username`.
- **Sharing.** Downloadable PNG cards for questions and answers, QR codes, native sharing and social previews.
- **Studio and question library.** A bilingual library of 1,000 questions in 10 categories, saved collections, and designed question cards whose links can be revoked one by one.
- **Duo.** Private two-player rooms with synchronized reveals, open to members and invited guests.
- **Admin console.** Users, reports, question library, team, audit log and system health, behind two-step verification.
- **Arabic and English.** Full right-to-left layouts, with light, dark, black and system themes.
- **Mobile first.** Layouts are tested from 320 px wide, and the site can be installed as an app with optional push notifications.

## Tech stack

| Layer     | Technology                                                                    |
| --------- | ----------------------------------------------------------------------------- |
| Web app   | Next.js 16 (App Router), React 19, TypeScript 5, Tailwind CSS 4               |
| Web data  | TanStack Query, Axios, React Hook Form, Zod                                   |
| Languages | next-intl                                                                     |
| API       | Node.js 22, Express 5, Joi                                                    |
| Database  | PostgreSQL 18, Sequelize 6 with versioned migrations                          |
| Realtime  | Socket.IO 4                                                                   |
| Media     | sharp, with local disk storage in development and Cloudflare R2 in production |
| Security  | Helmet, express-rate-limit, bcrypt, JSON Web Tokens, Cloudflare Turnstile     |
| Testing   | Node.js test runner, Playwright                                               |
| Hosting   | Railway                                                                       |

## Security

- **Cookie sessions.** Access tokens last 15 minutes and refresh tokens rotate. Session cookies are HttpOnly and SameSite=Strict, and in production also Secure and host-only. Owners can review their sessions and sign out other devices.
- **CSRF protection.** Every write needs a custom request header, and browser requests must come from an allowed origin.
- **Security headers.** Pages use a nonce-based Content Security Policy and cannot be framed. The API uses Helmet, and private pages are never cached or indexed.
- **Rate limits.** Limits apply per visitor, and sensitive actions are also limited per account or per recipient.
- **Turnstile.** When configured, Cloudflare Turnstile protects registration, anonymous messages and account recovery, and appears at sign-in after repeated failures.
- **Sender privacy.** Messages are stored without the sender's account, IP address or browser details. Follow-ups and blocking rely on keyed hashes of a random browser token, scoped to one thread or one recipient. The token itself is never stored.
- **Staff accounts.** Staff need a verified email and an authenticator app, with single-use recovery codes. Access follows the owner, admin and moderator roles, sensitive actions ask for the password and a code again, and console changes are written to an append-only audit log.

## Quality

| Suite                  | Command                 | Tests                                                                    |
| ---------------------- | ----------------------- | ------------------------------------------------------------------------ |
| Backend unit tests     | `npm test`              | 26                                                                       |
| PostgreSQL integration | `npm run test:postgres` | 62: 5 configuration checks and 57 scenarios on a temporary real database |
| Browser tests          | `npm run test:e2e`      | 51 Playwright tests in 17 files, against a production build and real API |

The browser tests cover both languages, all themes, phone to desktop widths, sharing, Duo and the admin console. ESLint and Prettier check both projects, and the web app also has a strict TypeScript check.

## Architecture

The backend lives in [BACK-END](BACK-END) and uses Node.js, Express, Joi, Sequelize, and PostgreSQL. Express routes handle HTTP and validation. Services implement session management and recipient-scoped message operations. PostgreSQL stores profile media keys, and the storage adapter keeps the WebP bytes on disk for local development or in private Cloudflare R2 for production. The server checks the migration state before opening the HTTP port.

The web application lives in [FRONT-END](FRONT-END). It uses Next.js App Router, React, strict TypeScript, Tailwind CSS, Axios, TanStack Query, and next-intl. Routes and layouts live under `src/app`. Feature code for authentication, inbox, sharing, and settings lives under `src/features`. The browser calls the API through the same origin.

The [OpenAPI specification](BACK-END/openapi.json) describes endpoints, authentication, CSRF requirements, and response schemas.

## Local setup

Use Node.js 22.13 or newer in the Node.js 22 series and a dedicated UTF-8 PostgreSQL 18.3 or a newer PostgreSQL 18 release. Install the locked dependencies from the project root.

```sh
cd BACK-END
npm ci
```

Set the following variables in the shell or a private `BACK-END/.env` file. Keep credentials and token-signing keys out of Git.

| Variable               | Purpose                                                                                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`             | Run mode. Use `development` for local use.                                                                                  |
| `DATABASE_URL`         | PostgreSQL connection URL for development or production.                                                                    |
| `TEST_DATABASE_URL`    | Separate PostgreSQL URL for test mode. The integration suite creates and supplies its own temporary database.               |
| `JWT_SECRET`           | An unpadded base64url value generated from at least 32 random bytes.                                                        |
| `ALLOWED_ORIGINS`      | Comma-separated list of exact browser origins. Use HTTPS origins in production.                                             |
| `PORT`                 | HTTP port, defaulting to 9000.                                                                                              |
| `DB_POOL_MAX`          | Maximum PostgreSQL connections per process, defaulting to five.                                                             |
| `DB_ALLOW_SELF_SIGNED` | Defaults to `false`. `true` is allowed only in production with `sslmode=require` on a private `.railway.internal` hostname. |
| `DB_SSL_CA`            | Optional PEM certificate or bundle for verified PostgreSQL TLS.                                                             |
| `STORAGE_PROVIDER`     | `local` is the development and test default. Production requires an explicit choice.                                        |

Apply migrations to the dedicated database, then start the API.

```sh
NODE_ENV=development npm run db:migrate
NODE_ENV=development npm run db:status
npm start
```

Run these checks from `BACK-END`.

```sh
npm run lint
npm run format:check
npm test
npm run test:postgres
```

The PostgreSQL integration suite requires local PostgreSQL server tools and a non-root user. It creates a private temporary cluster under `BACK-END` and shuts it down after the test. See the [backend guide](BACK-END/README.md) for migration, rollback, and browser session details.

### Frontend

Set `ALLOWED_ORIGINS=http://localhost:3000` in the backend for the default local web origin. From the project root, open a second terminal and run:

```sh
cd FRONT-END
npm ci
BACKEND_API_URL=http://127.0.0.1:9000 npm run dev
```

Open `http://localhost:3000`. `BACKEND_API_URL` is the server-side HTTP(S) origin for the `/api` rewrite and server-side public reads. The development default is `http://127.0.0.1:9000`. `ROASTRUTH_PUBLIC_ORIGIN` controls canonical URLs, Open Graph metadata, share links, and QR codes. It defaults to `http://localhost:3000` during development and `https://roastruth.com` in production. Set it explicitly when using a different local hostname or port.

```sh
npm run typecheck
npm run lint
npm run format:check
npm run build
PLAYWRIGHT_BROWSERS_PATH=.cache/playwright npx playwright install chromium
npm run test:e2e
```

The browser suite uses ports 4317 and 4318 with a new PostgreSQL cluster under `FRONT-END`. It uses synthetic accounts and an isolated production build. Browser dependencies must be available locally. Test artifacts go to `FRONT-END/build/playwright`.

### Production topology

Attach `roastruth.com` to the Railway frontend service and serve it over HTTPS. Keep the Express backend and PostgreSQL on Railway private networking. The browser uses same-origin `/api/*` requests, and the Next.js rewrite forwards them to the private backend. Configure `BACKEND_API_URL` for both the frontend build and runtime. Keep the backend free of public domains and public TCP proxies. Where an old public alias remains active, redirect it to `https://roastruth.com` at the edge.

| Railway service | Variable                                   | Production value                                                                                                      |
| --------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Frontend        | `ROASTRUTH_PUBLIC_ORIGIN`                  | `https://roastruth.com`                                                                                               |
| Frontend        | `BACKEND_API_URL`                          | Private HTTP origin such as `http://backend.railway.internal:9000`. Use the actual service hostname and backend port. |
| Backend         | `NODE_ENV`                                 | `production`                                                                                                          |
| Backend         | `HOST`, `PORT`                             | `::` for Railway private IPv6. Use a consistent port such as `9000`.                                                  |
| Backend         | `ALLOWED_ORIGINS`                          | `https://roastruth.com`                                                                                               |
| Both, optional  | `ADMIN_ORIGIN`                             | `https://admin.roastruth.com` serves the admin console on its own host. Unset keeps it at `/{locale}/admin`.          |
| Backend         | `DATABASE_URL`, `JWT_SECRET`               | Private PostgreSQL URL with TLS, and the existing private session-signing secret.                                     |
| Backend         | `STORAGE_PROVIDER`                         | `r2`                                                                                                                  |
| Backend         | `R2_ENDPOINT`, `R2_BUCKET_NAME`            | Account S3 API endpoint and `roastruth-media`.                                                                        |
| Backend         | `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Bucket-scoped R2 S3 credentials stored as private variables.                                                          |

Run PostgreSQL migrations once before starting the backend. For existing uploads, follow the media migration guide before switching the provider. Build the frontend, then serve it with `npm start` in `FRONT-END`. Production cookies are host-only, Secure, HttpOnly, and SameSite=Strict. Preserve the CSRF request header and avoid caching private routes, API responses, or HTML carrying a CSP nonce. Configure trusted proxy addresses before relying on forwarded client addresses for rate limiting. The API and migration CLI share PostgreSQL TLS settings. [Railway TLS configuration](BACK-END/README.md#postgresql-tls-on-railway) · [Media migration guide](BACK-END/README.md#migrating-existing-media-to-r2)

## Public Q&A and sharing

Open Settings → Reply preferences to choose the initial visibility for new replies. Private is the default. Every reply can override it, and changing the default leaves existing replies alone. Hiding a profile removes its public Q&A, avatars and social links from application endpoints while preserving its stored settings. Archiving a message changes its inbox folder. Deleting the message removes its reply, while deleting the reply keeps the message.

Public profiles live at `/{locale}/profile/{linkId}` (also `/u/{username}`) and public replies at `/{locale}/reply/{publicReplyId}`. The `{linkId}` and `{publicReplyId}` paths use opaque identifiers, while `/u/{username}` uses the username. Username changes leave sessions, inbox ownership and these links intact. The first change is immediate and subsequent changes have a configurable 30-day cooldown. Usernames are unique under Unicode case folding. Changing the message link stops the previous one from working, and the public profile never reveals a custom link.

An image can be downloaded from either a public or a private reply. Browser file sharing requires device support, and sharing a private image also requires confirmation. Facebook and X can open their web sharing flows for a public reply URL. Instagram and Snapchat use the device share menu when available, with manual upload from a PNG as a fallback. Files render in the browser, and long posts can span several cards. Export each page at its selected format.

| Format    | Pixels      |
| --------- | ----------- |
| Story     | 1080 × 1920 |
| Portrait  | 1080 × 1350 |
| Square    | 1080 × 1080 |
| Landscape | 1200 × 675  |

Public reply pages and their Open Graph images are generated on request. External platforms can retain previews, downloads or reposts after the original is hidden or deleted. Roastruth has no way to recall those copies.

The site logo, reply card exports, and social previews use the approved vector artwork in `FRONT-END/public/logo-light.svg` and `logo-dark.svg`. The PWA and Apple touch icon use the matching Roastruth symbol.

Profile photos and custom covers default to local storage in development. Production uses the private `roastruth-media` bucket through the same authorized API routes. [Backend storage guide](BACK-END/README.md#profile-pictures-and-storage)

## Current limitations

Password sign-in remains available for existing unverified accounts. Licensed public-card fonts ship with the frontend. Email delivery, provider sign-in, Turnstile and Web Push are configured independently. Persistent notification history is available through the account bell. The service worker handles push delivery and does not cache authenticated pages. [Release configuration and rollback](BACK-END/README.md#release-configuration)

HTTP rate-limit buckets are local to each process. The signed ingress configuration supports per-visitor budgets behind Railway and Cloudflare. Browser refresh continues to use Web Locks when available.

## Moderation

Recipients can report a message from their inbox. Signed-in visitors can also report a public Q&A once per reply, with categories for personal information and impersonation. Moderators can review, dismiss, or restrict reported public Q&A. A restricted question remains in its owner’s inbox and cannot be republished. Report snapshots and decision events survive deletion. Define a retention period and deletion procedure before collecting reports from the public.

The report queue lives in the admin console at `/en/admin/reports` and `/ar/admin/reports`, next to users, the question library, the team, the audit log and system health. The first owner is granted with `npm run admin:grant` from `BACK-END`, and staff use an authenticator app. See [admin console and staff provisioning](BACK-END/README.md#admin-console-and-staff-provisioning).

### Profile covers and inbox search

Settings includes twelve illustrated cover presets and a 3:1 crop preview for custom uploads. Presets and uploads persist on the account, and owners can reset to the default red mountains cover. Custom images are available publicly while the profile is visible. [Backend cover configuration](BACK-END/README.md#profile-covers)

Inbox search matches text in received messages and replies. Search applies alongside the active filters, and pagination stays tied to the current search.

## Roastruth V2

Every account has two links. The message link is the case-preserving username, for example `https://roastruth.com/Ziad`, and opens a send-only page. The profile link, `https://roastruth.com/u/Ziad`, shows the avatar, bio and public answers; it also answers to earlier usernames, and older `/profile/{id}` links keep working. An owner can add a custom ending to the message link, such as `https://roastruth.com/Ziad~close-friends`, or go back to the plain link in one tap. Only the active message link receives messages; the others stop working, and question links follow the active one. While a custom link is active, the profile and public answers neither show it nor accept messages or follow-ups. Earlier usernames redirect to the plain link while it is active. Accounts that still used a random ending from before custom endings were moved to their plain link; the migration records each move so it can be rolled back. Older `/send/{id}` links open the message link while it is public. Blocked senders stay blocked on every link, and every address stays reserved for its owner, including after account deletion.

Explore includes the bilingual question library, quick prompts and saved collections. Studio publishes independently revocable question cards in Story, Square and Landscape formats. Anonymous messages and structured answers arrive in Inbox. Duo offers private two-player conversations with synchronized reveals for signed-in or invited guest participants.

The frontend and backend use Socket.IO on their existing same-origin connection. The initial deployment supports one backend instance and uses PostgreSQL for durable state. See the backend README for migration, storage, transport and rollback details. [Backend operations](BACK-END/README.md#question-library-studio-and-duo)
