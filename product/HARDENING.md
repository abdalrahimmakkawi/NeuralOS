# NeuralOS reliability review

## Baseline and boundaries

Review branch from local a076d2c. Its tree 0f0cf7c9 matches PR #1 head 8b7ae8f9. File locations below refer to that baseline. The [course chapter outline](https://www.youtube.com/watch?v=XFNggsFFZJw) informed the review of tool loops, retrieval, inference operations and evaluation. No transcript-specific assumptions.

- React → local server/http.ts (trusted single operator) or server/cloud/http.ts:200 (Supabase verified bearer) → accounts/engine. Workspace selection is hostile input. server/cloud/db.ts scopes PostgreSQL transactions, role checks and RLS. server/cloud/engine.ts:28 hydrates one workspace into ephemeral SQLite, then saves by revision compare-and-swap. The 16 MB JSON snapshot and per-request reindex bound scalability. Storage upload uses a temporary permit and precedes the DB commit, so conflicts can leave orphaned objects.
- Repository snapshots and private imports → server/brain.ts:170–319 → FTS5 current lines → requested job → human release → worker → human verification → optional pending lesson. Model picks indices only. Untrusted documents and task requests can contain instructions. Agent search excludes private uploads. A workspace member and an external agent token are distinct concepts, but the API currently authenticates a user, not a delegated service principal.
- Separate policy imports → server/store.ts:160–335 → authorization → server/compiler.ts and core.ts:284 canonical validation of three grammars → regression → publication → simulated registry → optional human gate. Corrections append drafts. Policy sources are absent from Brain search. Historical publications must remain readable.
- server/cloud/ai.ts and managed.ts isolate provider credentials, bind private connectors, reserve metered spend and enforce deadlines. Model responses cross a trust boundary even after TLS. Successful network responses are buffered as unbounded JSON. Unknown spend must remain reserved.
- Baseline build, tests, offline benchmark and all browser suites passed. tests/benchmark.ts has 16 policy decisions and 23 returned citations, no retrieval labels. tests/cloud.test.ts uses PostgreSQL via PGlite with fixture Auth and Storage. CI runs browser tests but real Supabase is a separate manual job.

## Priorities before changes

1. Freeze synthetic relevance and abstention labels. Reproduce replay and evidence failures. Measure before tuning.
2. P0. Bind runs to scoped request IDs and charge once in the same transaction. Today store.ts:142 creates a run on every retry, engine.ts:137 charges before validation and brain.ts:350 re-logs replays. Reject stale workers even before another worker claims the lease.
3. P0. Check source content, identity, line, revision and permissions before release and commit. brain.ts:317 and engine.ts:319 check only IDs/status. Separate the bounded planner from the renderer and verifier. Preserve the existing AgentPort and HTTP adapter. No shell, graph, second orchestrator or new MCP privilege boundary.
4. P1. Project authorized procedures into scoped search, invalidate outdated evidence, evaluate lexical and metadata ranking. Keep draft corrections isolated. Bound provider response reads and add safe operational signals.
5. Rehearse an authenticated update and cross-workspace denial, add CI gates and record staging evidence separately. No deployment or paid inference.

## Review branch behavior

The project keeps its existing React UI, tool registry, AgentPort and HTTP /v1 surface. The supervised orchestrator in server/runtime.ts accepts a released job, prepares at most five 380-character excerpts, makes zero or one evidence selection call per attempt and permits one deterministic preview. An unsent draft, excerpt or route is the only output. The selected indices must be unique and in range. The verifier rerenders from the immutable snapshot and compares the artifact before commit. Brain checks current metadata, line number, quote and content at release, completion and human verification. No action can be supplied by the model. Generated content never enters approved knowledge automatically.

Brain uses workspace-local FTS5 with a temporary policy index. The line-v1 chunk identifier covers document ID, source version, exact line number and original text. One eligible line is a chunk. Blank, nontext, over-2,500-character and excluded demo lines are skipped. Authorizing a newer policy with the same exact title invalidates prior search, task and execution evidence. An explicit correction stays out of the index until published. Historical sources and results remain inspectable. The API denies private procedure search to /v1/brain. The published skill still exposes the citations it needs. The authenticated UI can search private approved procedures. Session prompts are never automatically indexed.

Search keeps up to 48 candidates per index, applies term coverage and numeric constraints, and uses exact document titles for single-line lookup. It returns up to eight hits. The instruction pattern filter is a heuristic. The security boundary is permission checking, strict facts, reviewed publication and server-defined tools. Relevance can fail on paraphrases or similar rules. The evaluation supports lexical and metadata improvements on the fixed cases. It does not establish a benefit from embeddings, a graph or an LLM reranker.

## Reproduce and review

Use Node 24 in product. Leave provider and payment secrets unset. Run the following commands with Chromium available. The cloud fixture applies the checked-in migrations to PGlite and runs the real HTTP server with simulated Auth and Storage.

```sh
npm ci --ignore-scripts
npx --no-install playwright install chromium
npm run build:production
npm test
npm run benchmark
npm run evaluate
npm run test:ui
npm run test:cloud-ui
```

The retrieval labels were committed in ef2c6a6 before the runtime changes. In a worktree at that revision use `node tests/evaluate.ts --baseline` to collect the failing baseline without the new gate. CI uses the enforcing command. tests/procedure.ts exercises two authenticated principals via HTTP. tests/cloud-ui.mjs imports one synthetic policy, opens the matched Brain line, publishes both revisions and verifies the new decision in Chromium.

| Fixed synthetic workload | Baseline | Review branch |
|---|---:|---:|
| First result matches document and line | 7/17 | 17/17 |
| Mean reciprocal rank at 8 | 0.412 | 1.000 |
| Unsupported queries correctly return nothing | 3/5 | 5/5 |
| Exact returned search citations | 10/10 | 17/17 |
| Search p50 / p95 in ms, 440 local lookups | 0.069 / 0.221 | 0.326 / 0.664 |
| Raw policy / compiled policy decisions | 16/16 each | 16/16 each |
| Exact citations returned by simulations | 23/23 | 23/23 |

The production build, 19 legacy assertions, 31 Node tests and three browser suites passed. These are single-machine observations from a successful suite run. Search incurred extra work for policy projection and verification. The same labels guided tuning so this is regression coverage. Generalization remains unmeasured. Nine baseline misses were policy lines outside the old search corpus. The raw comparator is deterministic, with no live LLM. In the same run, 16/16 tool or no-tool checks and 3/3 approval holds passed. Local simulation p50 was 1.02 ms and p95 was 2.21 ms for 16 cases. Offline inference cost was $0. Latency excludes network and hosted inference. Invalid zero-day duration has no policy citation because it fails an input constraint. Initially the test incorrectly required a quote there. The browser test also initially timed out on a label including select options. Both assertions were corrected and rerun.

## Existing staging evidence

No code, schema or configuration was deployed or changed on the host. The test created two synthetic accounts and workspaces and used the offline provider. The deployed PR version required a separate import into each of Brain and Policy sources. Both Supabase email confirmations arrived and issued distinct confirmed sessions. The public health probe returned 200 and the anonymous state request returned 401. A later Render root request returned 502 once and recovered on retry. The cause was not established.

- The private Storage bucket and RLS flags were checked on staging. The authenticated owner downloaded the exact source and the outsider received HTTP 400 without its contents.
- The separate Brain lookup found line 5. The compiler accepted the authorized procedure. Six days returned READY under the seven-day threshold. A correction draft kept v1 active. Publication at five days rejected new v1 execution and returned MANAGER_REVIEW with no preview and the exact revised quote. Owner approval yielded a separate READY result, and replay of approval was denied. The original publication and audit event were unchanged.
- Before invitation the second account could not access the first workspace, skill, run, source or approval. The invited member could read but could not compile. Removal restored access denial. The test used two plus-addresses on the connected NeuralOS Gmail account and requested sign-out for both sessions. Synthetic records remain for review. There was no paid inference or payment.
- The existing staging build was verified separately from the local branch. The unified import, new archive path for corrections, lease changes, new operational endpoints and request-key semantics need a repeat on an approved deployment. The two aliases share one mailbox. Browser tests used local Auth fixtures. Staging used external email confirmation and authenticated HTTP.

## Operations and migration

1. Back up workspace state, private objects and the encryption key separately before any approved release. Follow [SAAS.md](SAAS.md) for the original four migrations and restricted login. Apply 005 rate_windows before deploying the new image. It creates one private table with RLS and no changes to existing tables. The previous image ignores it. Leave the table in place on application rollback. Keep the current Render service, health path and Supabase project. No index backfill is required. Temporary policy data rebuilds from the authorized snapshot. Existing line references without a chunk ID are checked against their exact source. Legacy cloud agent results without a principal remain in workspace history but cannot be fetched by a new principal through the agent result endpoint.
2. Use GET /livez for process liveness, /healthz for the existing database check and /readyz for database plus worker health. The worker reports unavailable on a failed poll or a heartbeat older than 120 seconds. These probes do not prove Auth, Storage or model reachability. With an owner/admin bearer and X-Workspace use GET /api/ops for ready, running, expired, failed and retried job counts. Correlate X-Request-Id with JSON HTTP logs. Only fixed route labels, opaque IDs, status and elapsed milliseconds are logged. Never log request bodies, query strings, authentication headers or document text.
3. Send the same UUID in the JSON key field on retries of POST /v1/simulations or a Brain submission. The scope is workspace, authenticated principal and actor. Conflicting payloads fail. Legacy simulations without keys create distinct runs. A concurrent snapshot conflict may return 409. Refresh and retry with the same key. Committed runs and submissions consume quota atomically. Replaying a historical result is not permission to run a stale skill. Fetch the final human decision via the simulation ID.
4. For an expired lease, check /api/ops, database connectivity and audit history. The next worker can reclaim after 100 seconds. Late completions and cancelled work cannot overwrite state. Standard retries stop after three attempts. Managed inference has one attempt per job. Reconcile unknown spend with provider usage before any resubmission. Never clear uncertain holds to restore capacity. Offline preview remains the default fallback when managed inference is unconfigured. See [MANAGED-AI.md](MANAGED-AI.md).
5. Before rollback, stop new releases and drain workers. Older binaries do not enforce these freshness or replay checks. Retain the snapshot and audit trail. Prefer fixing forward or isolating writes until the stricter checks are restored. Do not restore a stale snapshot over newer approvals.

## Remaining work

Profile the remaining full snapshot reads and consider partitioning large workspaces. Reconcile orphaned uploads from Storage and database commit races. Add delegated agent identities, provider reconciliation dashboards and a larger independently collected query set. BYOK usage is attempt-limited and billed by the customer's provider. Only managed inference has platform monetary reservations. Cancellation discards stale results but cannot guarantee a remote inference stopped. No live inference, paid resources, external tool actions, new MCP server, model training or production rollout were attempted.

## Staging release follow-up

Cloud search now keeps separate in-memory FTS5 projections for up to four workspaces per process with an eight-million-byte aggregate source budget. This budget excludes SQLite overhead. Each synchronous lookup refreshes only changed, added or retired documents from an authorized snapshot. The worker and API continue to recheck permissions and evidence against authoritative state. Eviction or restart drops the derived index. A cold search rebuilds it. Reading the full snapshot and checking signatures still costs time proportional to source size.

The larger CI fixture in tests/scale.ts contains 1,200 synthetic handbooks with 7,200 lines. The first test of unknown alphanumeric identifiers returned unrelated hits in 32/32 cases. Matching numeric identifiers as whole tokens now gives 32/32 abstentions, alongside 32/32 absent salary queries and 128/128 exact first lines. A single changed handbook caused one reindex. This is a deterministic near-duplicate stress test. Measure real vocabulary and traffic separately before sizing infrastructure.

Authenticated requests use fixed PostgreSQL minute windows shared across processes. The limits are 150 requests per verified user across workspaces and 1,200 connector requests per paired workspace. Invalid connector traffic still has a local prefilter. Counters contain a subject UUID, kind, minute and count. Each subject reuses one row. No keys or prompts are logged. A database fault fails closed. On sustained 429 responses, wait for the next minute and verify the caller backs off. On 503 inspect the database role, table grants, migrations and worker health before resuming. Keep managed inference unconfigured and live payments disabled for staging.
