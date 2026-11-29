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

Browser writes to authentication and private account routes require `X-Roastruth-Request: 1`. If an Origin header is present, it must match the allowlist. Responses for private routes use `Cache-Control: no-store`. Access tokens expire after five minutes. Refresh tokens expire 30 days after login, including after rotation. Clients should serialize refreshes across requests and tabs. Reuse of a rotated token revokes its family, including the token returned by the winning request during a concurrent refresh. Logout invalidates the current family. Logout from all devices revokes all families for the account. In-flight requests that already passed authentication can finish.

Authentication and sending limits use the direct client IP and are local to each process. The public aliases share five submissions per minute. Registration allows five requests per minute, login ten, refresh thirty, logout thirty, and logout from all devices ten. Link regeneration allows five per minute. A deployment behind a reverse proxy needs a reviewed trusted-proxy and rate-limiting setup. No sender IP, device data or identifier is persisted with messages.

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

The owner may upload raw JPEG, PNG or WebP up to 5 MiB. Sharp checks the format, dimensions, decoded pixel count and integrity, and creates a 512 × 512 WebP without EXIF or location metadata. The API stores only a random key in PostgreSQL. Owner avatar delivery requires authentication. Public delivery requires a visible profile and a key that still belongs to that profile.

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

## Email verification and account recovery design

Email is a login identifier when accompanied by the password. Verification and recovery require proof of mailbox possession and are pending approval of a delivery integration. Until then, an unverified address can occupy a unique email slot and no self-service recovery is available. Uniform responses reduce direct account enumeration. Immediate password-based activation still leaves registration state open to inference.

- Before enabling delivery, add a purpose-specific token table referencing the user and the intended email. Use a cryptographically random opaque token, store only its digest, and record issuance, expiration and consumption. Use a unique digest and a lookup index for outstanding tokens. Bind verification to the normalized address and issue a new challenge after a change.
- Rate-limit requests by IP and identifier. Use uniform responses and avoid returning token details. Construct email links from a configured HTTPS origin. Deliver the token only to the mailbox, keep it out of logs, and require an explicit POST confirmation to consume it.
- Consume a token once inside a transaction that checks the digest, purpose, expiration, address and account state. Verification sets `email_verified_at`. Recovery is available only for verified addresses. A successful password reset replaces the hash and revokes all session families in the same transaction.
- Decide how unverified email reservations expire and how changes to verified addresses are confirmed before a public launch. Profiles without credentials require independent proof of ownership and have no public adoption endpoint.

## Database and verification

Run `npm run db:seed` only in an isolated development or test environment. The seeder uses synthetic data with fixed identifiers. `npm run db:unseed` removes its sample rows in a transaction and refuses to remove profiles with dependent data.

The account migration preserves prior profiles and messages. Its rollback refuses to discard any populated account, inbox or refresh-session state introduced by the release. Back up and verify a restore on an isolated database before changes to persistent data. If a rollback would discard state, use a reviewed forward correction or restore separately and reconcile later writes before redirecting traffic. Startup never synchronizes schemas or imports legacy database records.

`npm test` runs HTTP contract tests on loopback and isolated R2 adapter tests with a mocked SDK client. `npm run test:postgres` requires local PostgreSQL server tools and a non-root user. It creates and removes a private cluster inside the project and verifies migrations, authentication, messaging, reply ownership, profile links, username concurrency, media handling and moderation. It also exercises R2-backed API routes and media migration with synthetic storage. `npm run lint` checks JavaScript. Use `npm run format:check` to check formatting.

## Moderator provisioning

Use a dedicated account and verify the operator's identity through an approved channel before assigning access. Obtain the account UUID through the authorized operator workflow. A public messaging link, username, or unverified email address is insufficient evidence of ownership. Run provisioning only on the intended database, using the authorized database operator role.

Set the `account_id` variable in a trusted interactive `psql` session to the agreed account UUID. Confirm that the statement returns the intended ID.

```sql
BEGIN;
INSERT INTO moderators (user_id)
SELECT id FROM users
WHERE id = :'account_id'::uuid AND email IS NOT NULL AND password_hash IS NOT NULL
RETURNING user_id;
COMMIT;
```

To revoke moderation access, the operator can remove the membership row by account UUID. Past decision events retain the responsible account ID. Access is checked for every queue, detail, and decision request. The queue returns report metadata. The detail route returns the reported snapshots and optional note. Moderators cannot browse recipients' inboxes. A public reply report preserves the question and reply as they appeared when reported. A restriction hides the reported question and its current reply and prevents publishing that question again. Reports and decisions remain in the database after source content is deleted. Set a retention policy and define secure removal before enabling public moderation operations.

Public submissions share a five-per-minute IP budget and a 50-per-minute public-link budget per process. Private message reporting allows ten requests per authenticated account per minute. Public reporting accepts one report per account per reply and allows eight requests per account per minute with an additional IP limit. Moderator queue and detail requests each allow 60 per account per minute, and decisions allow 20. These in-memory limits are local to each process.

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
