# NeuralOS SaaS deployment and review

This branch adds a cloud runtime to the existing product. The original site remains at repository root. Nothing in the build uploads the local SQLite database, reviewer links or company files. The local application and cloud application use separate stores. There is no automatic migration of personal data.

## Reproduce the checks

From product/ on Node 24.14+ with Git and npm installed, use a full repository checkout for the original repository fixture.

```sh
npm ci --ignore-scripts
npm run build:production
npm test
npm run benchmark
npx --no-install playwright install chromium
npm run test:ui
npm run test:cloud-ui
docker build -t neuralos-review .
```

The Node entry point is `npm run start:production`. It requires the cloud environment below. The production container starts the same TypeScript entry point directly. Never expose `npm start` as a hosted service. It is the original loopback-only developer mode.

## Deployment sequence after approval

1. Review the feature branch against the prior local application at a5bfbbb. The GitHub master snapshot at 25cedb9 contains only the marketing site. A future PR to master must also include the two earlier product commits. Only after publication approval, push the reviewed branch and run the Product verification workflow. The manual workflow also starts a disposable local Supabase stack with Docker. Inspect the results before connecting any real customer data.
2. Use a separate, approved Supabase staging project and a Render service in nearby regions. Start with a free project if available. Do not upgrade a plan without approval. In Supabase Auth enable email and password and require email confirmation. Disable anonymous signup. Configure the exact HTTPS Render origin as Site URL and allow only the necessary HTTPS redirects. Configure transactional SMTP, abuse controls and email rate limits before onboarding users.
3. In the staging SQL editor, inspect existing roles, schemas, bucket policies and backups first. On a clean installation run [001 tenants](supabase/migrations/20261230171007_tenants.sql) then [002 Storage](supabase/migrations/20261230171015_storage.sql) , [003 Managed AI](supabase/migrations/20261230171023_managed_ai.sql), [004 scoped archive](supabase/migrations/20261230171308_scoped_archive.sql) and [005 shared rate windows](supabase/migrations/20261231173238_rate_windows.sql), each once. If migrating an earlier checkout, match the first three migrations by name before applying only the outstanding migrations. Their filenames now match the hosted migration history. Stop the previous workers and web processes during the upgrade, back up first and review any workspace defaults before resuming. Record the applied filenames and commit. These are ordered migrations, not rerunnable setup scripts. If using an existing Supabase migration pipeline, use that pipeline instead of also executing SQL manually. Keep schema neural out of Exposed schemas.
4. In a privileged database session create the runtime login once. Use an interactive password prompt to avoid recording a password in SQL history. Example using psql connected to the staging project as its database administrator

```sql
create role neural_login login noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
grant neural_runtime to neural_login;
\password neural_login
```

5. Use the Supabase Connect panel's direct database connection on port 5432 or IPv4 session pooler on port 5432. Substitute neural_login for postgres, retaining the project ref suffix for the session pooler. Percent-encode the password. Examples with placeholders only

```text
postgresql://neural_login:<encoded-password>@db.<ref>.supabase.co:5432/postgres
postgresql://neural_login.<ref>:<encoded-password>@<session-pooler-host>:5432/postgres
```

6. Configure [Render Blueprint](../render.yaml) from the repository root on the approved branch. Review the preview before applying. The Blueprint uses the free Docker web service, product/ as context, product/Dockerfile, automatic deployment off, and GET /healthz. First Blueprint application starts a deployment. If the final service hostname is assigned during creation, update APP_ORIGIN and Auth redirects to match it exactly before testing. Render sets PORT. The Docker image runs as node. Alternatively use Node 24.14+, root directory product, build command `npm ci --ignore-scripts && npm run build:production` and start command `npm run start:production`.
7. Supply secrets through Render's environment settings. Use [.env.cloud.example](.env.cloud.example) as the variable list. The five required settings are APP_ORIGIN, DATABASE_URL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and KEY_ENCRYPTION_KEY. On Render, APP_ORIGIN defaults to RENDER_EXTERNAL_URL. Use the project's HTTPS API URL and sb_publishable_ key. Only the publishable key and URL are included in the UI. Storage uses the verified user's token with a server-issued, path-specific insert permit lasting at most 30 seconds. The server revokes the permit immediately after the upload. Require verified database TLS. If necessary supply PG_CA with the Supabase CA PEM, using literal backslash-n line breaks. Omit SSL query overrides. Generate KEY_ENCRYPTION_KEY once in a trusted terminal and preserve a recovery copy in a secret manager

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

   Do not rotate this key without re-encrypting saved BYOK values or planning to re-enter them. Set OPENAI_MODELS to a comma-separated allowlist of models supporting Chat Completions JSON output. Keep Stripe variables absent until running sandbox tests.

8. Confirm GET /healthz returns HTTP 200 with ok true. It checks access to the job and managed metering tables. It does not probe external providers. Requests to /api/state without credentials must return 401. Create two verified accounts. Create a team and an independent workspace. Import only synthetic documents. Verify the bucket neural-sources is private and check that a nonmember cannot fetch either a protected API record or the corresponding storage object. Invite the second account by generating a code in Settings & billing. Communicate it privately. It is email-bound, single use and expires in 48 hours. Verify role limits and removal. Review Supabase security advisors, logs, backups, restore and key management before considering a production release.
9. From Policy sources compile the loan example, approve it, run it and verify its evidence. In Source library use Sync GitHub to fetch the nine public marketing files, then approve them. Submit and release a Brain task, restart the service and check the queue. Free web services can sleep, delaying work until wake-up. Test load, failover, job retries and backups on the actual staging environment before relying on the worker.
10. Roll back by disabling intake and the worker, keeping backups of both PostgreSQL and Storage, and redeploying a compatible prior image. The previous local application cannot read the cloud tables. Use a reviewed forward migration or restore into a separate environment for database rollback. Never drop a shared schema or bucket as a routine rollback.

## Trust boundaries

The browser authenticates with Supabase Auth. Its SDK stores the session in sessionStorage. The API validates the access token with Supabase Auth on each call, verifies confirmed identity, then resolves current membership from PostgreSQL. Send `Authorization: Bearer <user-access-token>`, `X-Workspace: <uuid>` and JSON. GET /api/account with no workspace lists memberships. A client-supplied workspace ID never grants rights.

- Owners manage billing, roles through invitations and removal, model choice, credentials and connector pairing. Admins review policies, release work and invite members. Members can read shared workspace data, submit sources and tasks, run approved simulations and evaluate. Only a team has invitation rights. One owned workspace per plan per identity is currently supported. Membership is shared across the whole workspace. No confidential subfolders exist within a team.
- The /v1 endpoints retain retrieval, task proposal, approved simulation and polling. Use a dedicated member identity for an agent. A local reviewer link or old agent token has no cloud authority. The cloud worker claims released jobs automatically. Direct job execution via the old run command is disabled in cloud mode. Agent APIs do not allow approvals.
- Server queries run inside transactions with SET LOCAL ROLE neural_runtime and transaction-local identity. The private schema has RLS and is inaccessible to application users except for membership and scoped path checks for Storage. Worker, webhook, invitation redemption and connector paths set a trusted internal context. This is an explicit server trust boundary. Never give clients the database login or encryption key. Hosted authenticated roles cannot set these internal claims through the application.
- PostgreSQL persists a versioned workspace snapshot and normalized queue, quota, invitation, inference and audit records. Each evaluation reconstructs a fresh in-memory SQLite search index for one tenant. Revision checks reject stale writes with 409. Text extracted from manual imports is archived privately at workspace-id/document-id.txt. Original files are not uploaded. Storage and PostgreSQL writes are separate. Failed or conflicting saves may leave an orphaned private object. The index has a 16 MB serialized-state ceiling, and each operation reloads it. This design requires load testing and incremental indexing before larger deployments.
- The worker leases one job at a time for 100 seconds using SKIP LOCKED. It allows up to three attempts, delays retries, reclaims abandoned leases and discards late results after cancellation. Managed inference jobs get one attempt to prevent duplicate charges on ambiguous failures. Evidence retirement or changing the selected provider blocks a pending model task. In-flight provider calls may still consume quota. Delivery is at least once. No worker action sends email, runs model-written code or writes to GitHub.
- Billing, membership and AI events are persisted without provider secrets. AI requests are counted before calling a provider, including retries and failures. Limits are shared per workspace and UTC calendar month. Up to 10 AI attempts per minute per workspace and 150 authenticated requests per user per minute per instance. The request limiter is process-local. Use edge abuse protection before public exposure. Agent submissions and simulations consume the runs budget, including rejected attempts after reservation. Model response budgets and request timeouts are bounded. The call limits apply across providers. Managed AI also has token and spending limits detailed below.

## Model setup

Both plans default to **NeuralOS Managed AI**. [Managed AI operations](MANAGED-AI.md) covers routing, approval, budgets, incident handling and extensibility. The default preview uses local rules and exact excerpts without sending model traffic. In Settings & billing the owner can instead select offline rules, private Ollama, or OpenAI and provide a BYOK credential. The server encrypts it with AES-256-GCM, unique nonce and workspace ID as authenticated context. It is never returned to clients. The original policy compiler still validates generated output against supported grammars. The Brain accepts evidence indices only. A provider request contains selected workspace data, so review the provider's terms and data processing before enabling it.

For Ollama, keep the model service bound to 127.0.0.1:11434. On a trusted machine use a local-only model and set OLLAMA_NO_CLOUD=1 for Ollama. Do not use a tunnel, inbound port or public listener. Choose Ollama in the owner settings, save the exact model tag, then create a connector token. Copy [.connector.env.example](.connector.env.example) to .connector.env in product/ on that machine, restrict file permissions or inject values from a secret manager. Set NEURALOS_ORIGIN to the trusted HTTPS service origin, NEURALOS_CONNECTOR_TOKEN to the one-time displayed credential and OLLAMA_MODEL to the same installed tag. Run `npm ci --ignore-scripts` and `npm run connector`. One connector is paired per workspace. Only its token digest is persisted server-side. Poll and completion POSTs are authenticated outbound HTTPS. Requests expire after 50 seconds. The connector gives inference 41 seconds. Use a smaller warmed model if necessary. Rotating or disconnecting revokes the old token. Treat the paired host as a trusted processor of that team's data.

## Test billing only

The default test plans are $19/month individual with one seat, 100 AI attempts and 500 runs, and $79/month team with five seats, 500 AI attempts and 2,500 runs. These are proposed values, configurable in cents and integer counts. A 14-day trial starts per workspace. Expired subscriptions block execution and new work. Read access and recovery settings remain. Seat acceptance is serialized under a workspace lock.

Use an isolated Stripe sandbox. Register https://YOUR-HOST/stripe/webhook for customer.subscription.created, customer.subscription.updated and customer.subscription.deleted. Configure STRIPE_TEST_KEY and STRIPE_TEST_WEBHOOK_SECRET together. Never enter live credentials. The backend checks raw-body signatures, rejects live events, retrieves the subscription, checks its plan price and grants time only for an active test subscription. A success redirect cannot authorize access. Existing test subscriptions must match the configured prices. Do not change price settings mid-test. Verify checkout, expiration, cancellation and webhook replay in Stripe's sandbox. Manage test cancellations through the sandbox dashboard. There is no live-payment activation flag. Any future live integration requires a separately reviewed change, verified business bank account and confirmed eligibility.

## Cost assumptions

USD monthly estimates before tax, using [Render pricing](https://render.com/pricing) and [Supabase pricing](https://supabase.com/pricing). Free staging can cost $0 within allowances, with sleeping and other restrictions. Entry-level always-on compute at $7 plus one $25 Supabase Pro project is about $32 if using the free Render workspace tier. Budget about $57 with Render Pro's $25 workspace charge. This assumes the included Supabase compute allowance covers the first small project. Additional compute, egress, database and file growth, SMTP, domain, monitoring, backups, managed and user-funded model charges and local Ollama hardware are separate. These are infrastructure estimates, not subscription prices.

References include [Render Blueprint fields](https://render.com/docs/blueprint-spec), [Supabase database connections](https://supabase.com/docs/guides/database/connecting-to-postgres), [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Storage access control](https://supabase.com/docs/guides/storage/security/access-control), [Auth identity verification](https://supabase.com/docs/reference/javascript/auth-getuser), [Stripe testing](https://docs.stripe.com/testing) and [webhook verification](https://docs.stripe.com/webhooks).
