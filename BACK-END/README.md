# Roastruth backend

Roastruth accepts anonymous messages at public messaging links and provides a private, account-scoped inbox. A previously created link continues to accept messages according to its reception settings. Existing profiles without credentials remain in the database. A username or public link cannot claim those profiles.

## Configuration and startup

Use Node.js 22.13 or later in the 22 series and a dedicated UTF-8 PostgreSQL 18.3 or newer PostgreSQL 18 database. Run the following commands from this directory.

- Set `NODE_ENV` to `development`, `test`, or `production`.
- Set `DATABASE_URL` to the PostgreSQL connection URL. Test mode uses `TEST_DATABASE_URL` only. For a private development or test Unix socket, set the URL's `host` query parameter to the absolute, URL-encoded socket directory.
- Set `JWT_SECRET` to an unpadded base64url value containing at least 32 random bytes. Generate a value for each environment and store it privately. For example, this command puts a generated value in the current shell environment without echoing it:

    ```sh
    export JWT_SECRET="$(node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))")"
    ```

- Set `ALLOWED_ORIGINS` to a comma-separated list of exact browser origins, including the app origin for same-origin browser writes. Production origins require HTTPS. Cookie-authenticated browser clients must be same-site with the API. Cross-origin same-site clients must use credentialed fetch and be on the allowlist.
- `PORT` defaults to 9000 and `DB_POOL_MAX` defaults to five connections per process.

Run `npm ci`, `npm run db:migrate` once per release from a single migration job, and then `npm start`. Use `npm run db:status` to inspect migration status. Startup checks all required migrations before listening. Environment files are local.

### PostgreSQL TLS on Railway

Production requires TLS and defaults to `sslmode=verify-full`. Certificate and hostname verification also apply to `sslmode=require` by default. If you have the database CA, set `DB_SSL_CA` to the PEM certificate or bundle and use `sslmode=verify-full`. The variable accepts line breaks or literal `\n` sequences.

For a Railway production database whose private endpoint presents a self-signed chain, set `NODE_ENV=production`, set `DB_ALLOW_SELF_SIGNED=true`, and use the private hostname with an explicit `sslmode=require` in `DATABASE_URL`. An example URL is `postgresql://USER:PASSWORD@postgres.railway.internal:5432/DB?sslmode=require`. This encrypts the PostgreSQL connection with certificate verification disabled for that connection. `DB_ALLOW_SELF_SIGNED` defaults to `false`. The app rejects `true` for public hosts, other environments, and other TLS modes. Use the same environment variables for `npm run db:migrate` and the API.

## API and browser sessions

The [OpenAPI specification](openapi.json) lists endpoint contracts. Requests with JSON bodies have a 32 KiB limit. The legacy public submission route `POST /api/messaged/{linkId}` remains an alias for `POST /api/messages/{linkId}`. The former username-only creation route returns 410.

Registration returns a uniform 202 response for new and duplicate identifiers. The login endpoint accepts a password and either the Unicode case-insensitive username or normalized email. Email addresses are unverified at this stage. Passwords are hashed with bcrypt at cost 12 and accepted with at least 12 characters and a maximum of 72 UTF-8 bytes. Login responses contain the account's ID, username and share link. Browser tokens are delivered in HttpOnly, SameSite=Strict cookies and use the Secure flag and `__Host-` prefix in production.

Browser writes to authentication and private account routes require `X-Roastruth-Request: 1`. If an Origin header is present, it must match the allowlist. Responses for private routes use `Cache-Control: no-store`. Access tokens expire after 15 minutes. Refresh sessions expire 60 days after authentication, or 30 days for staff accounts. Rotation preserves that deadline. A matching device cookie lets the browser recover from an interrupted refresh. Confirmed reuse revokes the session family. Users can revoke device sessions under Settings → Security. In-flight requests that already passed authentication can finish.

Authentication and sending limits use the direct client IP and are local to each process. The public aliases share five submissions per minute. Registration allows five requests per minute, login ten, refresh thirty, logout thirty, and logout from all devices ten. Message link changes allow ten per minute and availability checks forty. A deployment behind a reverse proxy needs a reviewed trusted-proxy and rate-limiting setup. No sender IP, device data or identifier is persisted with messages.

The default inbox excludes archived messages. The unread count and bulk read endpoint apply to this active inbox. Marking a message archived preserves its read status. Pagination uses a stable timestamp and UUID order, including PostgreSQL microseconds. Keep folder, read status, reply filter and sort the same between pages. A profile is private by default. Users can publish their display name, bio, username and reception state. Reception can be paused independently of profile visibility. Rotating the public link retires the old link for both sending and public profile access.

## Replies, usernames and public reads

The owner reply resource is `/api/me/messages/{id}/reply`. POST creates the only active reply, GET reads it, PATCH changes content or visibility, and DELETE removes the reply independently. A composite foreign key ties the reply to its message recipient. An owner-scoped transaction locks the parent message before reply creation, edits, or deletes. Inbox pagination filters can select `unreplied`, `replied`, `published` or `private` reply state.

PATCH `/api/me/profile` accepts `defaultReplyVisibility`, social links, display name, bio and privacy settings. New accounts and existing accounts start with a private reply default. Public Q&A is served by `GET /api/replies/profile/{linkId}` and `GET /api/replies/{id}`. Both require an enabled public profile and a currently published, unrestricted reply. Public output uses opaque identifiers and explicit field lists. An archive action changes the inbox folder only. API responses, public pages and social previews use no-store.

The username availability and update operations use `/api/me/profile/username`. PostgreSQL 18 Unicode case folding enforces uniqueness and lets a renamed account sign in with the new handle. If existing spellings collide under case folding, the migration aborts and rolls back. An operator must resolve the affected accounts explicitly before retrying. The account UUID and opaque links are independent of the username. Existing username spelling and existing profile text are preserved during migration.

| Optional setting                | Default                                                    |
| ------------------------------- | ---------------------------------------------------------- |
| `REPLY_MAX_LENGTH`              | 2000 Unicode code points. Maximum configurable value 2500. |
| `DISPLAY_NAME_MAX_LENGTH`       | 50 Unicode code points. Maximum 80.                        |
| `BIO_MAX_LENGTH`                | 160 Unicode code points. Maximum 500.                      |
| `USERNAME_CHANGE_COOLDOWN_DAYS` | 30 days after each change. Maximum 365.                    |

Profile links for Facebook, X, Instagram and Snapchat require HTTPS, an allowlisted hostname, and a supported profile path. The optional website requires an HTTPS URL without credentials. Account-provided links open in the visitor's browser. The backend never requests their contents.

## Profile pictures and storage

The owner may upload raw JPEG, PNG or WebP up to 5 MiB. Sharp checks the format, dimensions, decoded pixel count and integrity, and creates a 512 × 512 WebP without EXIF or location metadata. The API stores only a random key in PostgreSQL. Owner avatar delivery requires authentication. Public delivery requires a visible profile and a key that still belongs to that profile. Image keys never change their bytes, so each key is its ETag: browsers keep images privately (`Cache-Control: private, no-cache`) and revalidate every time, and the visibility check runs before any `304`, so hidden or suspended profiles are never served from a cached copy.

Image replacement keeps the previous object until its database reference changes. If the upload fails, the previous reference stays active. The API clears an old reference before attempting to remove its object. Startup cleanup lists objects older than 24 hours and checks each key for database references under the same PostgreSQL advisory lock used by writers. Failed deletes can be retried on a later startup. Each environment needs its own bucket or local storage directories paired with its database.

| Backend variable             | Purpose                                                                                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `STORAGE_PROVIDER`           | `r2` for Railway production. `local` defaults in development and tests. Production requires an explicit value.                     |
| `R2_ENDPOINT`                | Account S3 HTTPS endpoint such as `https://<account-id>.r2.cloudflarestorage.com`. Use the account endpoint without a bucket path. |
| `R2_BUCKET_NAME`             | `roastruth-media` in production. Use a separate bucket for any other R2 environment.                                               |
| `R2_ACCESS_KEY_ID`           | Private R2 S3 access key ID.                                                                                                       |
| `R2_SECRET_ACCESS_KEY`       | Private R2 S3 secret access key.                                                                                                   |
| `ROASTRUTH_AVATAR_DIRECTORY` | Local avatar directory. Defaults to `.cache/avatars` under `BACK-END` in development.                                              |
| `ROASTRUTH_COVER_DIRECTORY`  | Local cover directory. Defaults to `.cache/covers` under `BACK-END` in development.                                                |

Create `roastruth-media` as a private bucket. Leave its public development URL disabled and keep it free of public domains or public access bindings. Grant the backend S3 credentials read and write access scoped to this bucket, including list and delete. The AWS SDK uses region `auto`. Keep the R2 variables on the backend service only. PostgreSQL and API responses keep the same opaque UUIDs. The adapter maps them to `avatars/<key>.webp` and `covers/<key>.webp`. The API serves image bytes after checking access and sends `Cache-Control: no-store`.

When R2 is selected, the server validates all settings and checks bucket access before listening. Local test defaults use `.cache/avatars-test` and `.cache/covers-test`, and the integration suites supply isolated directories. For an explicit production `local` setup, both directory variables must be absolute paths on a persistent volume. Keep all local storage private and away from web-server static roots and cache eviction.

### Migrating existing media to R2

Obtain operator approval before any production migration step. Rehearse on an isolated database, local media copy, and separate R2 bucket. Take and verify a paired backup of PostgreSQL and the existing avatar and cover directories. Arrange a maintenance window that pauses media writes and keeps API startup sweeps from running until verification and cutover are complete. Use an authorized process with access to the actual source files, such as the host or volume where the previous API stored them.

From `BACK-END`, export `NODE_ENV`, the corresponding database URL, and `ROASTRUTH_AVATAR_DIRECTORY` and `ROASTRUTH_COVER_DIRECTORY` for the source. Supply the destination R2 variables for copy and verification. The utility reads the supplied process environment. Run each command in order and check its exit code and summary before proceeding.

```sh
npm run media:migrate -- --dry-run
npm run media:migrate -- --copy
npm run media:migrate -- --verify
```

Add `--allow-production` after the mode flag for each approved run with `NODE_ENV=production`. Dry-run is the default mode and reads only the source database and local files. Copy writes missing referenced objects with a create-only condition, then reads them back to compare bytes. Existing objects are accepted only when their bytes match. Verification compares every referenced file with its R2 object using a read-only database snapshot. Missing or different bytes yield a nonzero exit code. Resolve them before switching providers. All modes preserve the database references, source files, and existing R2 objects.

After verification succeeds, set `STORAGE_PROVIDER=r2` and start the R2-backed API. Through the frontend, verify owner access and public visibility for both media types before ending maintenance. Keep the paired backup and source storage through the rollback window. Once R2-backed media writes resume, reverting to local storage also requires reconciling post-cutover media and database references.

## Accounts, delivery and notifications

Email and username password sign-in continue to use the existing Roastruth session and rotation code. Existing unverified addresses retain their status and can still sign in with a password. Owners can verify those addresses from Connected accounts. Email-code login and recovery require a verified address. A successful reset consumes the code and revokes existing session families atomically. Codes expire in ten minutes, support five attempts, and have a sixty-second resend cooldown. Public request responses are uniform. OAuth challenges use browser-bound state and PKCE. Google also uses a nonce and validates the signed OpenID Connect token. First-time sign-ins complete username onboarding, and X onboarding verifies an email through Brevo. An email collision asks the user to sign in to the existing account and connect the provider explicitly.

In-app activity is retained for 90 days. Notification preferences control in-app delivery, push and immediate or daily email. Optional activity email and push start off. Security email starts on for verified addresses when delivery is configured. Daily digests are queued for the next UTC day boundary. The encrypted PostgreSQL delivery queue retries transient failures up to five times, deduplicates jobs and softens activity bursts. Email and push credentials remain server-side. Logout and account changes invalidate the session bound to a push subscription. Push payloads contain only the notification language. Treat the public app origin, provider callbacks and browser push device keys as distinct from the existing private R2 integration.

### Release configuration

Use Node.js 22 and the existing Railway topology. Set the frontend service root to `FRONT-END` and the backend service root to `BACK-END`. Keep PostgreSQL and Express private, keep the browser API and Socket.IO on the same public origin, and allow the frontend build and runtime to reach the private backend. Keep the existing R2 bucket private and preserve its server-side variables and bucket ACL. Ensure the frontend deployment includes `public/card-fonts` and its licenses.

| Service                                             | Variables                                                                                | Values                                                                                                    |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Both                                                | `NODE_ENV`, `ROASTRUTH_PUBLIC_ORIGIN`                                                    | `production`, `https://roastruth.com`                                                                     |
| Frontend                                            | `BACKEND_API_URL`                                                                        | Private backend HTTP(S) origin, using the actual Railway hostname and port                                |
| Backend                                             | `PORT`, `HOST`, `ALLOWED_ORIGINS`                                                        | Railway service port, an address reachable on Railway private networking, and `https://roastruth.com`     |
| Backend                                             | `DATABASE_URL`, `JWT_SECRET`, `STORAGE_PROVIDER`                                         | Existing private PostgreSQL URL with TLS, existing session secret, `r2`                                   |
| Backend                                             | `R2_ENDPOINT`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`              | Existing private account endpoint, bucket and scoped credentials                                          |
| Backend, as needed                                  | `DB_POOL_MAX`, `DB_SSL_CA`, `DB_ALLOW_SELF_SIGNED`                                       | Existing database settings. Follow the TLS rules above                                                    |
| Backend, for email verification and recovery        | `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `EMAIL_CONTENT_FORMAT`                 | A transactional key and a verified sender. Defaults are `no-reply@roastruth.com`, `Roastruth` and `html`. |
| Backend, optional                                   | `GOOGLE_AUTH_ENABLED`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Enable with `true` plus the web client credentials and `https://roastruth.com/api/auth/google/callback`   |
| Backend                                             | `X_AUTH_ENABLED`                                                                         | X sign-in is disabled. X social sharing is available.                                                     |
| Backend, optional                                   | `TURNSTILE_ENABLED`                                                                      | Preserve the environment’s current setting. The frontend reads the effective setting from the API.        |
| Backend, with Turnstile                             | `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `TURNSTILE_HOSTNAME`                       | Managed widget keys and `roastruth.com`. The hostname defaults to the public origin’s hostname            |
| Backend, optional                                   | `WEB_PUSH_ENABLED`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`             | Set to `true` with a stable P-256 key pair and a reachable contact such as `mailto:ops@roastruth.com`     |
| Both, for visitor-specific throttling               | `TRUSTED_PROXY_SECRET`                                                                   | The same unpadded base64url secret of at least 32 random bytes on Express and Next.js                     |
| Frontend, for verified Cloudflare visitor addresses | `TRUSTED_INGRESS_SECRET`                                                                 | A separate secret also configured in the Cloudflare edge rule that overwrites `X-Roastruth-Ingress-Proof` |

In Google Cloud, configure the OAuth consent screen, create a **Web application** client and register the exact HTTPS redirect URI above. The authorization request uses `openid email profile`. Use Google’s consent-screen test users before publishing the client. [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)

In Brevo, authenticate `roastruth.com` and verify the `no-reply@roastruth.com` sender before enabling the backend key. In Cloudflare DNS, enter the exact Brevo-provided domain-verification TXT record and DKIM records from that account’s wizard. Set or reconcile the single `_dmarc` TXT record with the existing mail policy. Leave DNS-only mail verification records unproxied. Use the generated values from Brevo and avoid replacing existing mail or DKIM records for unrelated senders. [Brevo senders and domains](https://developers.brevo.com/docs/getting-started-with-senders-and-domains)

Attach `roastruth.com` to the Railway frontend and enter the custom-domain DNS target and any verification TXT record supplied by Railway in Cloudflare. Leave the backend without a public domain. If using Cloudflare for visitor IPs, configure an edge request header rule or Worker on the canonical hostname to overwrite `X-Roastruth-Ingress-Proof` with the dedicated ingress secret. Preserve Cloudflare’s own `CF-Connecting-IP` on that hop. Next.js discards any client-supplied forwarding proof and signs verified IP, method, path and time for Express. No browser-facing service should reveal either proof secret. Requests without verified ingress use a shared fallback budget plus endpoint and account limits. Test forged headers through the Railway alias and through Cloudflare before cutover. [Railway edge networking](https://docs.railway.com/networking/edge-networking)

When Turnstile is enabled, use a Managed widget for `roastruth.com`. The server checks the declared form action, hostname, challenge age and single use. Local tests mock Siteverify. [Cloudflare server-side validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)

#### Admin host

Setting `ADMIN_ORIGIN=https://admin.roastruth.com` on both services serves the admin console from the same frontend service on that host. Paths are `/{locale}` and `/{locale}/users` and so on, and sign-in is at `/{locale}/login`. The host serves only the console, sign-in and the APIs they call, and it is never indexed. It also offers no service worker or install manifest. On the main host, `/{locale}/admin` and `/api/admin/*` answer 404. The backend adds the admin origin to the allowed origins and accepts admin writes only from it. Sessions on the two hosts are separate because the cookies are host-only. The console asks for the authenticator code once per sign-in and stays unlocked for as long as that sign-in lasts, across reloads, browser restarts and access token refreshes. Lock, sign-out, a password change and losing the role end it. Sensitive actions still need a password and code from the last 5 minutes.

Attach the host to the Railway frontend as a custom domain. In Cloudflare, add the CNAME that Railway gives, proxied, plus any verification TXT record. Extend the ingress-proof rule and, when Turnstile is on, the widget's hostnames to the admin host. To roll back, remove `ADMIN_ORIGIN` from both services and redeploy. The console then returns to `/{locale}/admin`.

Generate the VAPID pair in a private environment with the command below and put the values in the backend secret store. Keep the private key out of terminal recordings and shared logs. Keep the key pair across releases. Browsers must re-subscribe after a rotation. iOS browser push requires adding Roastruth to the Home Screen and granting permission there. [WebKit push requirements](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)

```sh
node -e 'const e=require("node:crypto").createECDH("prime256v1");e.generateKeys();const d=e.getPrivateKey();process.stdout.write(JSON.stringify({VAPID_PUBLIC_KEY:e.getPublicKey().toString("base64url"),VAPID_PRIVATE_KEY:Buffer.concat([Buffer.alloc(32-d.length),d]).toString("base64url")})+"\n")'
```

### Migration and rollback

1. Take a PostgreSQL snapshot or custom-format backup, capture the private R2 object inventory and current Railway variables, and verify a restore on an isolated service. Keep address reservations, publication snapshots and refresh sessions in the backup. Keep the existing JWT secret stable so queued work remains readable.
2. Run `npm run db:status` and `npm run db:migrate` from `BACK-END` before the new backend starts. This update requires `20261129000360-optional-email-verification.js`. It adds pending email claims while retaining the unique constraint on assigned addresses. It leaves existing accounts and sessions unchanged. Keep the existing Railway pre-deploy migration command. Coordinate the frontend rollout with the backend release.
3. Build the frontend with `npm run build`. Keep crawlers able to reach the exact public username routes and `/{locale}/card/...?format=social` images without a login challenge. Respect the app’s no-store responses and bypass Cloudflare caching on API, sharing image and Duo paths. Keep request logging free of cookies, request bodies, OAuth query strings, invitation paths and secrets.
4. Verify old accounts, public routes, R2, Socket.IO, anonymous messaging, and the optional integrations in order. Use separate controlled test users and verified test mailboxes for any live smoke tests. Run a loopback or staging dry run first. Confirm Instagram, Snapchat, and WhatsApp handoff on installed apps, plus the real X and WhatsApp link unfurls.
5. Roll back application versions first and leave the additive migrations in place. A schema rollback drops delivery jobs, connected-account and notification data, so use it only against a restored backup with an explicit reconciliation plan for writes made after the snapshot. If rolling back to a version without OAuth, account for users with provider-only credentials before disabling their sign-in path. Restore the matching R2 data only if the rollback changes storage references.

## Link visits

A public page reports its own visit with `POST /api/visits` after it has loaded and is on screen, so link previews never count. The server skips known bots, the owner's signed-in browser, blocked senders, and paused, hidden or retired links. The answer is 204 either way.

`link_visits` stores the link, a coarse source and the time. It has no visitor column and no reference to messages. Each visitor counts once per link per UTC day. The browser keeps a random `rt_visit` cookie until the day ends, and the process holds a keyed hash of it in memory only, under a random key that changes every day. A restart forgets the hashes, so a returning visitor can count again that day. Several API instances would each count separately. The daily cleanup deletes visits older than 30 days, and reads already leave them out.

`GET /api/me/visits` returns the owner's list in pages of 30. `GET /api/me/visits/count?since=` takes the start of the day or week in the owner's time zone. Rolling back `20261202000200-link-visits.js` drops only this log. Roll back the application first, because the new backend requires the migration.

## Database and verification

Run `npm run db:seed` only in an isolated development or test environment. The seeder uses synthetic data with fixed identifiers. `npm run db:unseed` removes its sample rows in a transaction and refuses to remove profiles with dependent data.

The account migration preserves prior profiles and messages. Its rollback refuses to discard any populated account, inbox or refresh-session state introduced by the release. Back up and verify a restore on an isolated database before changes to persistent data. If a rollback would discard state, use a reviewed forward correction or restore separately and reconcile later writes before redirecting traffic. Startup never synchronizes schemas or imports legacy database records.

`npm test` runs HTTP contract tests on loopback and isolated R2 adapter tests with a mocked SDK client. `npm run test:postgres` requires local PostgreSQL server tools and a non-root user. It creates and removes a private cluster inside the project and verifies migrations, authentication, messaging, reply ownership, profile links, username concurrency, media handling and moderation. It also exercises R2-backed API routes and media migration with synthetic storage. `npm run lint` checks JavaScript. Use `npm run format:check` to check formatting.

## Admin console and staff provisioning

The admin console lives at `/en/admin` and `/ar/admin`, and its API at `/api/admin`. Staff roles are `owner`, `admin` and `moderator`. Anyone without a role gets the generic 404 for every page and endpoint. Each endpoint checks its own permission on the server.

| Permission                                                     | Owner | Admin | Moderator |
| -------------------------------------------------------------- | ----- | ----- | --------- |
| Overview, users list and detail, report queue, content removal | yes   | yes   | yes       |
| Full email addresses (moderators see masked ones)              | yes   | yes   | no        |
| Suspension, session revocation, messaging lock                 | yes   | yes   | no        |
| Question library, team, audit log, system health               | yes   | yes   | no        |
| CSV export of the user list                                    | yes   | no    | no        |

The first owner is granted from a server shell only. The account needs a verified email address and a password. Verify the person through an approved channel first and run the command against the intended database.

```sh
NODE_ENV=production npm run admin:grant -- <username> owner
NODE_ENV=production npm run admin:grant -- --reset-mfa <username>
```

After that, owners and admins manage the team in the console. Nobody can grant a role above their own, change a higher role or raise their own role. The database keeps at least one owner. On the first visit to `/admin`, a staff account enrolls an authenticator app. Unlocking requires a six-digit code or a one-time recovery code. An unlocked admin session lasts as long as the sign-in session it belongs to. Staff accounts sign in again 30 days after signing in; refreshing the session never extends that, and an account that receives a role later has its existing sign-ins limited the same way. Exports, suspension, session revocation and team changes also require the password and a code from the last five minutes. TOTP secrets are encrypted with a key derived from `JWT_SECRET`. Rotating that secret requires `--reset-mfa` for every staff account.

Every write, rejected attempt and CLI grant goes into the append-only `admin_audit` table with actor, action, target, reason and time. Staff only see reported content and content that is already public. The console never shows inbox messages, sender keys, tokens, password hashes or anonymous sender identity. Owners and admins see full email addresses; each distinct view is logged once as `user.email.view` with the account IDs shown, and repeats by the same staff member within 15 minutes add nothing. Moderators see masked addresses and can't search by email. User exports are CSV files with formula-like cells escaped, capped at 50,000 rows and logged as `user.export` with the filters and row count. User details show only stored data: profile, sign-in methods, device labels of active sessions, counts, live public Q&As, reports and staff actions. The console never shows network addresses. There is no way to sign in as another user.

Suspended accounts can't sign in. Their sessions end, and their public profile, Q&A and messaging link stay unavailable until the suspension is lifted or expires. A messaging lock closes the link without changing the owner's own setting. Hiding reported content keeps it in the owner's inbox and stops republishing. Restoring it publishes the reply again. Report snapshots and decisions remain after source content is deleted. Set a retention policy before collecting reports from the public.

Public submissions share a five-per-minute IP budget and a 50-per-minute public-link budget per process. Private message reporting allows ten requests per authenticated account per minute. Public reporting accepts one report per account per reply and allows eight requests per account per minute with an additional IP limit. Admin requests allow 120 per staff account per minute, writes 60, exports five and two-step verification attempts 20, with eight failed codes per account every 15 minutes. These in-memory limits are local to each process.

### Profile covers

Apply the additive migration `20261127001100-add-profile-covers.js` with `npm run db:migrate` before starting the updated server. Existing profiles use the bundled red mountains cover until their owners choose a preset or upload an image.

The cover upload accepts JPEG, PNG and WebP up to 8 MiB. The API decodes the image with pixel and dimension limits and writes a 1500 × 500 WebP without EXIF metadata. Uploads use opaque keys and a separate local directory or the `covers/` R2 prefix. Back up the media alongside the database.

Custom covers are served through the owner or public-profile routes described in [OpenAPI](openapi.json). Public requests require a visible profile. Presets are frontend assets and require no uploaded file. Replacing or resetting a cover removes the previous file after the new database state commits.

## Question library, Studio and Duo

Run `npm run db:migrate` with the existing Sequelize database configuration. The address migration backfills current accounts. Four incremental migrations install permanent public-address reservations, the bilingual library, Studio and Duo. The library migration validates the supplied dataset and imports it in its transaction. With the appropriate database environment already loaded, `npm run questions:import` repeats the validated import. The development fixture seed is independent.

Options use a composite question and option key. A Studio publication freezes its question, choices and design. Disabling a link is permanent. Responses retain their submitted language and flow through the recipient’s existing message moderation and publication controls. A recipient must explicitly publish a reply before it appears in public Q&A.

Duo reserves two seats per session. A host creates a 24-hour invitation and may replace it while waiting. Redemption consumes its hash under a row lock. Guests receive a random, HTTP-only, SameSite=Strict session cookie scoped by the database to their seat. Each round has an immutable question snapshot. Room mutations lock the session and check the expected round before proceeding. Either participant can skip the current round, which discards both answers and advances both players. Ending the session closes it for both. Clients can retrieve the partner’s answer only after both have answered the current round.

### Real-time transport

The frontend uses the existing same-origin API rewrite for Socket.IO at `/api/realtime`. The server listens on the existing Express HTTP port. Both client and server use the path without a trailing slash. Access-session cookies authenticate account rooms. The guest cookie authenticates a single Duo seat. The server checks the configured browser origin and verifies membership for each room subscription. Event payloads contain change types, session identifiers or seat presence. Clients fetch current state through authorized REST endpoints on notification and reconnection. Socket.IO can maintain a connection with authenticated HTTP long polling when the WebSocket upgrade is unavailable.

Run a single backend instance with the in-process adapter. Multi-instance operation requires a cross-instance Socket.IO adapter and a delivery strategy for committed database changes, plus sticky routing if long polling is enabled. Keep the backend private. The public frontend origin must be allowed by the existing API origin allowlist. An operator should verify WebSocket upgrades, bypass edge caching on API, Duo, profile and card paths, and avoid logging invitation paths, cookies or message bodies. Third-party social platforms can retain previews they fetched before revocation.

Studio background images use the existing provider with the controlled R2 prefix `backgrounds/`, or the `studio` subdirectory of the configured local cover directory. The bucket stays private. The media migration utility supports inventories from before and after the Studio migration. Use the existing dry-run, copy and verification process before switching providers. Preserve the original volume and a consistent database backup. New uploads after a provider switch must be reconciled before a rollback. Roll back the application first if necessary and retain the V2 tables and address reservations. The down migrations reject rollbacks that would discard protected user state.
