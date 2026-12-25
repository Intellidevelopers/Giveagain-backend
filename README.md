# GiveAgain API

One Express process serves REST, Socket.IO and an optional BullMQ email worker. MongoDB is the source of truth. Use Node 22.23 or later and a replica set with transaction support.

## Local startup

1. Install dependencies with `npm ci`. Copy .env.example to .env when configuring a fresh checkout. Generate two independent keys with `node -p "require('crypto').randomBytes(48).toString('hex')"`. Keep the existing .env for the migrated installation.
2. Start a local mongod with `npm run db:local`. Set MONGOD_BINARY if required. The script uses a single loopback replica on port 27124 and stores files in var/data. It does not use the default MongoDB port. A secured external replica set can instead be configured in MONGODB_URI.
3. Start the backend with `npm run dev`. Check http://127.0.0.1:4124/ready. Start the Next.js website from the sibling Giveagain directory with `npm run dev`.
4. Without SMTP, local registration and recovery mail goes to var/mail. Read only your own test message and remove expired mail. No code is returned by the API. Local uploads live in var/media and should stay with their database. Verification documents require an authenticated owner or administrator.
5. After verifying and onboarding an individual account, an operator can run `npm run admin -- email@example.org` to provision an administrator. Registration never grants administrative access.

## Provider setup

Configure only the backend .env. Cloudinary accepts a URL or separate fields. Quote values containing # or surrounding spaces. Percent-encode reserved characters in URL credentials only. Restart the API after changes.

- Set REDIS_URL to a redis:// or rediss:// TCP endpoint with persistence and no eviction. For local testing run npm run redis:local before the API with a redis:// URL using 127.0.0.1 port 6412 and a random 64-character lowercase hex password. Set REDIS_BINARY to the absolute redis-server path if the local Windows build is unavailable.
- Set GMAIL_EMAIL to the sender address and GMAIL_APP_PASSWORD to a 16-character [Google app password](https://myaccount.google.com/apppasswords) with two-step verification enabled. GiveAgain connects to smtp.gmail.com over TLS on port 465.
- Cloudinary uses CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET, or CLOUDINARY_URL. STORAGE_PROVIDER=auto switches new uploads when credentials are populated. Set cloudinary to require credentials, or local for development only. Existing disk assets still need var/media. Back up both asset metadata and the files.
- Run `npm run providers:check` from the backend folder to check Redis PING, SMTP verification and Cloudinary API ping. The command exits nonzero for missing services or failed connections. It does not send mail, enqueue jobs or upload files. For a live acceptance check, register a new test account on the website, verify the delivered email, upload an item photo and confirm the public listing renders it. Verify that anonymous requests to private documents are denied.

## Layout

- src/config.ts validates origins, secrets and provider configuration. src/database.ts establishes MongoDB and initializes indexes.
- src/app.ts configures HTTP handling. src/server.ts owns startup and shutdown. src/socket.ts handles authenticated member rooms.
- src/core contains the typed repository factory, versioned route registry, request dispatch, read projections and transactional command execution.
- src/modules/accounts owns users, organization profiles, team memberships, authentication, sessions, mail and preferences.
- src/modules/catalog owns items, campaigns, updates, needs and bookmarks.
- src/modules/exchanges owns requests, quantity assignments, collections and reviews.
- src/modules/communications owns messages, notifications, contact requests and subscriptions.
- src/modules/admin owns moderation, reports, audit records, categories, editable content and settings.
- src/modules/media stores asset references. Images are decoded and re-encoded with Sharp. Development uses disk. Production uses Cloudinary.
- scripts contains local database startup, operator provisioning, OpenAPI generation and the offline legacy importer. deploy contains PM2 and Nginx examples. test contains the isolated database harness and API tests.

## HTTP and data contracts

See [OpenAPI](openapi.json) for the route inventory and request field names. Run `npm run build` then `npm run docs` to regenerate. All operations except health and readiness use /api/v1. List endpoints support page and limit with a 100-record maximum. They return data plus pagination. An error includes an error string and an HTTP status. Most write calls return an id or ok. Uploads use JPEG data URLs in JSON, with multiple photos separated by a pipe. The request limit is 10 MB. Use returned /api/v1/media references when editing.

GET /workspace is the frontend composition endpoint. It returns me, people and rows scoped to the current session. The auth view omits collections. The thread option returns the most recent messages of the selected conversation. Older messages use GET /conversations/{id}/messages with before set to an ISO date. The catalog and member directory are still loaded as complete projections for client-side filtering. The paginated resource endpoints should replace that projection for high-volume deployments.

Passwords use bcrypt. The migration accepts the previous password hash until the next successful login. Verification and recovery codes last 15 minutes and have five attempts. The ga_access cookie holds a 15-minute signed JWT. The ga_refresh cookie holds a random rotating token backed by a hashed, expiring session. Requests check active membership and session revocation. Both cookies are HTTP-only, SameSite Lax and Secure in production. Only configured browser origins are accepted.

## Workflow

An available donation can be paused, resumed or withdrawn. A pending request can be withdrawn by the requester or declined or accepted by the owner. Approval reserves quantity and creates an assignment and collection with the request as its reference. The collection id equals the request id. Allocating the final unit reserves the listing and declines outstanding requests. Both parties must confirm before completion. Disputes stop confirmation and require operator investigation. Completed participants can submit one public review each. Transactions and unique indexes protect allocations, active requests, assignment creation, reviews, client message identifiers and bookmarks.

## Realtime and jobs

A signed-in Socket.IO connection joins its user room. Conversation ids are request ids. Clients can send conversation:join, conversation:leave, typing:start, typing:stop, message:send and message:read with conversationId. Message submissions accept text, image and clientId. The server emits refresh, message:new, message:sent, message:read, conversation:updated, typing:update, notification:new and socket:error. REST mutations publish changes only after commit. The website uses REST for message submission and socket events for updates.

The mail queue uses REDIS_URL when present. BullMQ retries delivery four times with exponential backoff and skips expired codes. GMAIL_EMAIL and GMAIL_APP_PASSWORD control Nodemailer. Configure Redis authentication, encryption and a no-eviction policy. The maintenance worker runs every five minutes when Redis is enabled. It expires listings after their UTC closing date, skips assigned donations with open handovers, sends reminders for scheduled collections due in the next day and clears expired verification challenges. Photos are processed synchronously. No scheduled cleanup of local development uploads is performed. Run a single API instance until a shared socket adapter and distributed rate limiter are configured.

## Tests and operations

Run `npm run typecheck`, `npm run lint`, `npm test` and `npm audit --omit=dev`. Vitest builds the service and uses Supertest, Socket.IO and a random test database on the local replica set. Only the named test database is dropped. Browser tests are in the Next project.

The offline importer is invoked with `npm run migrate -- path/to/legacy-file` against a stopped legacy writer. It reads existing data without changing the source and skips sessions and already imported identifiers. Keep var/legacy private and back up the database and media before moving environments. Do not repeat the migration against a different provider without migrating the assets too.

## Linux deployment

Use an unprivileged service account, a private authenticated replica set or Atlas with network restrictions, TLS Redis, a dedicated SMTP sender, and Cloudinary. Provide NODE_ENV=production, PORT, FRONTEND_URL as a comma-separated list of HTTPS origins, MONGODB_URI, JWT_SECRET, REFRESH_SECRET, REDIS_URL, GMAIL_EMAIL, GMAIL_APP_PASSWORD and CLOUDINARY_URL (or equivalent fields above) through a secret manager or a mode-600 environment file. Never deploy the development environment file or var/legacy.

Run `npm ci`, `npm run build` and `npm start` from the project root. Alternatively use `pm2 start deploy/ecosystem.config.cjs`, `pm2 save` and configure startup for the service account. Run the built web app separately on port 3124. Adapt deploy/nginx.conf to the domain and certificate paths, check with `nginx -t`, then reload. Permit external traffic only through the HTTPS proxy. The backend listens on loopback.

Monitor /health and /ready, PM2 restarts, HTTP errors, database latency, queue failure logs and disk usage. Use journald retention or pm2-logrotate. Enable encrypted daily snapshots and point-in-time restores. Store backups separately, protect private assets, and regularly test restoration into an isolated environment. Production provider connections and public deployment require separate verification.

## Local integration tests

Run npm run test:wiring with the sibling Giveagain frontend installed. Run npm run build and npm run test:modes with local MongoDB on port 27124 and dedicated empty local Redis databases 13 and 14. The smoke tests start temporary development and production servers with isolated data and synthetic provider credentials. They check routing and selected authenticated workflows without contacting Gmail or Cloudinary.
