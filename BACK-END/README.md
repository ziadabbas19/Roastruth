# Roastruth backend

This Express service creates public messaging links and accepts anonymous messages into PostgreSQL. Public links grant submission access only. A profile created by the current API has no login credential. Inbox reading is disabled until authenticated ownership is available.

## Configuration and startup

Use Node.js 22 and PostgreSQL 13 or later. Run commands from this directory. Configure an empty, dedicated database and role. Set `DATABASE_URL` in the environment or in a private `.env` file using `.env.example` as a template. Keep credentials out of source control. Set `NODE_ENV` explicitly to `development`, `test`, or `production`. Test mode reads only `TEST_DATABASE_URL`. `DB_POOL_MAX` defaults to five connections per process.

Install the locked dependencies with `npm ci`. Run `npm run db:status`, then `npm run db:migrate` once per release from a single migration job. Run `npm start` after the migration succeeds. Startup verifies the migration before opening the HTTP port. Production connections require TLS and verify the database certificate. A private certificate authority must be trusted by the Node.js runtime. Development and test connections can use a private Unix socket through an absolute, URL-encoded `host` query parameter.

## Public API

JSON requests have a 32 KiB body limit. Each route group allows five requests per client IP per minute, per process. The two submission URLs share one limit. The default network configuration uses the direct peer address. A deployment behind a reverse proxy requires a reviewed trusted-proxy configuration.

| Method and route | JSON body | Success |
| --- | --- | --- |
| POST /api/users | `{"username":"Sample Member"}` | 201 with `message` and a relative `/send/{publicLinkId}` link |
| POST /api/messages/{publicLinkId} | `{"content":"Your message"}` | 201 with `{"message":"Message sent anonymously"}` |
| POST /api/messaged/{publicLinkId} | Same as above | Existing submission URL with the same response |

After trimming outer whitespace, names are limited to 64 Unicode code points and messages to 2000. Minimum lengths retain the original JavaScript string-length rules of three UTF-16 units for names and two for messages. A single supplementary-plane emoji remains a valid message. Use a UTF-8 database for Unicode content. Usernames are case-sensitive. New links use a random UUID. Submission also recognizes the previous eight-character hexadecimal format. The service stores the recipient, message content, creation time and message ID. The rate limiter temporarily uses the direct peer address in memory. A separate frontend is required to serve the public share page.

Errors have an `error` string. Invalid input produces 400, unsupported content type 415, oversized requests 413, duplicate identifiers 409, a missing recipient or route 404, and rate limiting 429. Both public GET variants return 404.

## Database changes and recovery

The schema migration creates users, anonymous messages, and refresh session storage in one transaction. The inbox index orders each recipient's messages by creation time and ID. Session storage accepts a unique 32-byte digest and one unrevoked token per family. Token issuance and rotation require a subsequent authentication implementation.

For a clean development database, set `NODE_ENV=development` and run `npm run db:seed` after migrating. Seeder history is stored in PostgreSQL. `npm run db:unseed` removes the identified sample rows in one transaction. Additional messages or sessions associated with the sample profile prevent its removal.

Back up any database containing records and verify the restore in isolation before schema changes. The foundation rollback command (`npm run db:rollback`) takes a table lock and refuses to remove populated tables. For a clean test database, undo the sample data, roll back, migrate again, and check migration status. For a database with real writes, preserve it, restore the backup separately, and reconcile writes before redirecting traffic. The application does not synchronize or reset the schema at startup. It does not import or change MongoDB.

## Verification

`npm test` runs HTTP contract tests on an ephemeral loopback port with an in-memory persistence double. `npm run test:postgres` runs integration tests using local PostgreSQL server tools (`initdb` and `pg_ctl`) as a non-root user. It creates a new private cluster and socket inside this directory, overrides database settings for the test processes, and removes its own cluster after shutdown. A filesystem supporting PostgreSQL permissions and Unix sockets is required.
