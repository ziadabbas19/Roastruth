# Roastruth backend

Roastruth accepts anonymous messages at public messaging links and provides a private, account-scoped inbox. A previously created link continues to accept messages according to its reception settings. Existing profiles without credentials remain in the database. A username or public link cannot claim those profiles.

## Configuration and startup

Use Node.js 22.13 or later in the 22 series and a dedicated UTF-8 PostgreSQL 13 or later database. Run the following commands from this directory.

- Set `NODE_ENV` to `development`, `test`, or `production`.
- Set `DATABASE_URL` to the PostgreSQL connection URL. Test mode uses `TEST_DATABASE_URL` only. For a private development or test Unix socket, set the URL's `host` query parameter to the absolute, URL-encoded socket directory.
- Set `JWT_SECRET` to an unpadded base64url value containing at least 32 random bytes. Generate a value for each environment and store it privately. For example, this command puts a generated value in the current shell environment without echoing it:

    ```sh
    export JWT_SECRET="$(node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))")"
    ```

- Set `ALLOWED_ORIGINS` to a comma-separated list of exact browser origins, including the app origin for same-origin browser writes. Production origins require HTTPS. Cookie-authenticated browser clients must be same-site with the API. Cross-origin same-site clients must use credentialed fetch and be on the allowlist.
- `PORT` defaults to 9000 and `DB_POOL_MAX` defaults to five connections per process. Production PostgreSQL connections require TLS with certificate verification.

Run `npm ci`, `npm run db:migrate` once per release from a single migration job, and then `npm start`. Use `npm run db:status` to inspect migration status. Startup checks both required migrations before listening. Environment files are local.

## API and browser sessions

The [OpenAPI specification](openapi.json) lists endpoint contracts. Requests with JSON bodies have a 32 KiB limit. The legacy public submission route `POST /api/messaged/{linkId}` remains an alias for `POST /api/messages/{linkId}`. The former username-only creation route returns 410.

Registration returns a uniform 202 response for new and duplicate identifiers. The login endpoint accepts a password and either the case-sensitive username or normalized email. Email addresses are unverified at this stage. Passwords are hashed with bcrypt at cost 12 and accepted with at least 12 characters and a maximum of 72 UTF-8 bytes. Login responses contain the account's ID, username and share link. Browser tokens are delivered in HttpOnly, SameSite=Strict cookies and use the Secure flag and `__Host-` prefix in production.

Browser writes to authentication and private account routes require `X-Roastruth-Request: 1`. If an Origin header is present, it must match the allowlist. Responses for private routes use `Cache-Control: no-store`. Access tokens expire after five minutes. Refresh tokens expire 30 days after login, including after rotation. Clients should serialize refreshes across requests and tabs. Reuse of a rotated token revokes its family, including the token returned by the winning request during a concurrent refresh. Logout invalidates the current family. Logout from all devices revokes all families for the account. In-flight requests that already passed authentication can finish.

Authentication and sending limits use the direct client IP and are local to each process. The public aliases share five submissions per minute. Registration allows five requests per minute, login ten, refresh thirty, logout thirty, and logout from all devices ten. Link regeneration allows five per minute. A deployment behind a reverse proxy needs a reviewed trusted-proxy and rate-limiting setup. No sender IP, device data or identifier is persisted with messages.

The default inbox excludes archived messages. The unread count and bulk read endpoint apply to this active inbox. Marking a message archived preserves its read status. Pagination uses a stable timestamp and UUID order, including PostgreSQL microseconds. Keep folder, status and sort the same between pages. A profile is private by default. Users can publish their display name, bio, username and reception state. Reception can be paused independently of profile visibility. Rotating the public link retires the old link for both sending and public profile access.

## Email verification and account recovery design

Email is a login identifier when accompanied by the password. Verification and recovery require proof of mailbox possession and are pending approval of a delivery integration. Until then, an unverified address can occupy a unique email slot and no self-service recovery is available. Uniform responses reduce direct account enumeration. Immediate password-based activation still leaves registration state open to inference.

- Before enabling delivery, add a purpose-specific token table referencing the user and the intended email. Use a cryptographically random opaque token, store only its digest, and record issuance, expiration and consumption. Use a unique digest and a lookup index for outstanding tokens. Bind verification to the normalized address and issue a new challenge after a change.
- Rate-limit requests by IP and identifier. Use uniform responses and avoid returning token details. Construct email links from a configured HTTPS origin. Deliver the token only to the mailbox, keep it out of logs, and require an explicit POST confirmation to consume it.
- Consume a token once inside a transaction that checks the digest, purpose, expiration, address and account state. Verification sets `email_verified_at`. Recovery is available only for verified addresses. A successful password reset replaces the hash and revokes all session families in the same transaction.
- Decide how unverified email reservations expire and how changes to verified addresses are confirmed before a public launch. Profiles without credentials require independent proof of ownership and have no public adoption endpoint.

## Database and verification

Run `npm run db:seed` only in an isolated development or test environment. The seeder uses synthetic data with fixed identifiers. `npm run db:unseed` removes its sample rows in a transaction and refuses to remove profiles with dependent data.

The account migration preserves prior profiles and messages. Its rollback refuses to discard any populated account, inbox or refresh-session state introduced by the release. Back up and verify a restore on an isolated database before changes to persistent data. If a rollback would discard state, use a reviewed forward correction or restore separately and reconcile later writes before redirecting traffic. Startup never synchronizes schemas or imports legacy database records.

`npm test` runs HTTP contract tests on loopback. `npm run test:postgres` requires local PostgreSQL server tools and a non-root user. It creates and removes a private cluster inside the project and verifies migrations, authentication and messaging. `npm run lint` checks JavaScript. Use `npm run format:check` to check formatting.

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

To revoke moderation access, the operator can remove the membership row by account UUID. Past decision events retain the responsible account ID. Access is checked for every queue, detail, and decision request. The queue returns report metadata, and the detail route returns only the reported text and optional note. Moderators cannot browse recipients' inboxes. Reports and decisions remain in the database after the original message is deleted. Set a retention policy and define secure removal before enabling public moderation operations.

Public submissions share a five-per-minute IP budget and a 50-per-minute public-link budget per process. Reporting allows ten requests per authenticated account per minute. Moderator queue and detail requests each allow 60 per account per minute, and decisions allow 20. These in-memory limits are local to each process.
