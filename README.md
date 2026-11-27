# Roastruth

Roastruth is an anonymous Q&A platform. People send messages through an opaque messaging link. Account owners can save answers in their inbox or publish the question and answer together on their public profile.

## Features

- Password-backed accounts with username or email sign-in.
- Cookie-based sessions with short-lived JWTs, rotating refresh tokens, and logout from one or all devices.
- Anonymous message submission through a shareable link.
- Private inbox with cursor pagination, filters, sorting, unread counts, archive, and deletion.
- One editable reply per message, with private saving, publishing, unpublishing, and server-side reply filters.
- Opt-in public Q&A profiles with avatars, display names, bios and validated social links.
- Stable public reply pages and editable usernames with a change cooldown.
- Client-side PNG cards for questions and answers, with optional profile details, messaging links and QR codes.
- English and Arabic interfaces, right-to-left layouts, and light, dark, black, and system appearance settings.
- Copyable public links, native sharing on supported devices, and downloadable QR codes.
- Message reporting and a moderator queue scoped to explicitly reported content.

## Architecture

The backend lives in [BACK-END](BACK-END) and uses Node.js, Express, Joi, Sequelize, and PostgreSQL. Express routes handle HTTP and validation. Services implement session management and recipient-scoped message operations. PostgreSQL migrations define the tables, constraints, and indexes. The server checks the migration state before opening the HTTP port.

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

Open `http://localhost:3000`. `BACKEND_API_URL` is a server-side HTTP(S) origin for the /api rewrite. The development default is `http://127.0.0.1:9000`. Set `ROASTRUTH_PUBLIC_ORIGIN` to the external frontend origin for canonical Open Graph URLs. It defaults to `http://localhost:3000`.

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

Run migrations once before starting the backend. Build the frontend, then serve it with `npm start` in `FRONT-END`. Use one HTTPS origin for the browser and route `/api/*` to Express and other paths to Next.js through a reviewed reverse proxy. A Next.js API rewrite is also available when `BACKEND_API_URL` is set at build time. Both the allowed-origin list and HTTPS must reflect the browser's real origin. Backend production cookies are host-only, Secure, HttpOnly, and SameSite=Strict. Preserve the CSRF request header and avoid caching private routes, API responses, or HTML carrying a CSP nonce. Configure trusted proxy addresses before relying on forwarded client addresses for rate limiting. Back up PostgreSQL and rehearse recovery on an isolated database before upgrades.

The API and migration CLI share PostgreSQL TLS settings. See the [Railway TLS configuration](BACK-END/README.md#postgresql-tls-on-railway) for the private hostname exception and trusted CA setup.

## Public Q&A and sharing

Open Settings → Reply preferences to choose the initial visibility for new replies. Private is the default. Every reply can override it, and changing the default leaves existing replies alone. Hiding a profile removes its public Q&A, avatars and social links from application endpoints while preserving its stored settings. Archiving a message changes its inbox folder. Deleting the message removes its reply, while deleting the reply keeps the message.

Public profiles live at `/{locale}/profile/{linkId}` and public replies at `/{locale}/reply/{publicReplyId}`. Both use opaque identifiers. Username changes leave sessions, inbox ownership and these links intact. The first change is immediate and subsequent changes have a configurable 30-day cooldown. Usernames are unique under Unicode case folding. Rotating a messaging link explicitly retires the previous messaging and profile paths.

An image can be downloaded from either a public or a private reply. Browser file sharing requires device support, and sharing a private image also requires confirmation. Facebook and X can open their web sharing flows for a public reply URL. Instagram and Snapchat use the device share menu when available, with manual upload from a PNG as a fallback. Files render in the browser, and long posts can span several cards. Export each page at its selected format.

| Format    | Pixels      |
| --------- | ----------- |
| Story     | 1080 × 1920 |
| Portrait  | 1080 × 1350 |
| Square    | 1080 × 1080 |
| Landscape | 1200 × 675  |

Public reply pages and their Open Graph images are generated on request. External platforms can retain previews, downloads or reposts after the original is hidden or deleted. Roastruth has no way to recall those copies.

The site logo, reply card exports, and social previews use the approved vector artwork in `FRONT-END/public/logo-light.svg` and `logo-dark.svg`. The PWA and Apple touch icon use the matching Roastruth symbol.

Profile photos are stored locally under `BACK-END/.cache/avatars` by default. See the [backend storage guide](BACK-END/README.md#profile-pictures-and-storage) for configuration and future R2 migration.

## Current limitations

Email sign-in still requires the password. Email verification and self-service account recovery are design work pending a delivery integration and a policy for unverified email reservations. Existing profiles without credentials require separate proof of ownership. The policy pages and report retention policy require owner review. The web manifest is in place, with offline support pending.

Rate limits are local to each process and use the direct peer address. Browser refresh is coordinated with Web Locks. A browser without Web Locks or storage, or a refresh whose result is uncertain, may require signing in again.

## Moderation

Recipients can report a message from their inbox. Signed-in visitors can also report a public Q&A once per reply, with categories for personal information and impersonation. Moderators can review, dismiss, or restrict reported public Q&A. A restricted question remains in its owner’s inbox and cannot be republished. Report snapshots and decision events survive deletion. Define a retention period and deletion procedure before collecting reports from the public.

The moderator queue lives at `/en/app/moderation` and `/ar/app/moderation`. Access requires an authenticated account explicitly provisioned by a database operator. See the [operator procedure](BACK-END/README.md#moderator-provisioning).

### Profile covers and inbox search

Settings includes twelve illustrated cover presets and a 3:1 crop preview for custom uploads. Presets and uploads persist on the account, and owners can reset to the default blue mountains cover. Custom images are available publicly while the profile is visible. See the [backend cover configuration](BACK-END/README.md#profile-covers) for storage and migration details.

Inbox search matches text in received messages and replies. Search applies alongside the active filters, and pagination stays tied to the current search.
