For the cloud runtime, see the [SaaS deployment runbook](SAAS.md) and [Managed AI operations](MANAGED-AI.md). The local launcher below remains available for offline work.

# NeuralOS · Company Brain

Start with the [Company Brain guide](COMPANY-BRAIN.md) for repository indexing, local inference, task execution, routing and unsent email drafts. The original skill system is accessible through Policy sources. The instructions below cover that subsystem.

# NeuralOS 0.2 · Local intelligence workspace

Use **synthetic data only**. The product lives in its own product/ folder. The marketing site still runs separately from the repository root.

## Start

Use Node 24.14+ and npm. On Windows double-click **Start-NeuralOS.cmd** and open the private reviewer link printed in the terminal. Keep the terminal open. Alternatively, from this folder run

```sh
npm ci --ignore-scripts
npm run build
npm start
```

Open the complete link including its fragment. The browser moves the reviewer credential to tab session storage and clears the URL. Restarting rotates the reviewer credential. Keep the terminal and link private. The server only binds to 127.0.0.1 on port 4270 by default. Stop with Ctrl+C. Data persists in data/workspace.sqlite, ignored by Git. Node may print an experimental SQLite warning.

## Five-minute walkthrough

1. **Policy sources** opens with three authorized synthetic sources and zero published skills. Open **Equipment loan policy** and **Compile draft**. Inspect the quoted lines, JSON and regression checks. Choose **Approve & publish**.
2. **Simulation** starts at six days. **Run simulation** returns READY and a preview payload. Choose **Propose correction** on the original request. Give a rationale, select MANAGER_REVIEW and edit the last line to `Require manager approval above 5 days.`
3. **Authorize & propose draft** creates a new source version and tests the original request. Inspect the change and publish. Run the same request again. Expect MANAGER_REVIEW. **Approve this run** unlocks the preview for that exact request. Both records remain available.
4. Repeat with **Internal request routing**. Try payroll, an unknown category and an urgent request. For **New employee onboarding** toggle signed and contractor flags. Use Evaluations to replay tests, Version history for prior JSON and Audit log for decisions.
5. **Import source** accepts pasted text or a UTF-8 .txt or .md file up to 4,000 characters. Set a title and owner. Reusing a title increments its version. Inspect pending text before authorizing it. Search by title, owner or content.

### Supported policy format

Use the samples in the Brain as templates. Each nonblank line is one statement. The first identifies the skill. The loan grammar allows approval thresholds from zero through the maximum and a maximum between 1 and 365. Routing and onboarding use the sample order. Destinations may be IT, Finance or People. The checklist may be standard or remote. Unknown statements, instructions, duplicate rules and contradictions block compilation. Each draft uses one explicitly authorized document version. Documents are never merged automatically.

## Architecture

The [original site at 25cedb9](https://github.com/abdalrahimmakkawi/NeuralOS/tree/25cedb9f83be581741753c643b0f73ac1d6ce62c) mounts a single React page from Vite. Tailwind, Motion, Lucide, pointer effects and timed hard-coded examples provide the marketing experience. Contact links use email and Instagram. There is no application server, model execution, skill store or learning loop in the original files. The amber BrainCircuit icon and ivory site remain intact. The product uses the same symbol in blue.

- **Brain** — server/store.ts stores a local SQLite snapshot. Transactions serialize writes. Source IDs, title, owner, document version, one-based line and exact quote preserve provenance. Revisions, decisions and runs have separate records. No API edits published skills.
- **Compiler** — server/core.ts defines a strict Zod contract and exports [JSON Schema](skill.schema.json). The unchanged baseline/ engine and tests are from the supplied v0.1 ZIP. Its parser and simulator handle loans. Two bounded grammars cover routing and onboarding. server/compiler.ts accepts a provider-independent Generate function. A configured model produces ordered cited rules and draft contract fields from numbered source data. The server attaches provenance and isolated test cases and compares the entire typed result against an independent deterministic interpretation. The model receives neither test answers nor tool access. Any mismatch or provider failure stops compilation.
- **Execution** — server/http.ts serves the React build and separate agent and operator routes. Runtime checks enforce the current published version and fixed tool registry. Only pure loan, queue and checklist previews exist. Missing fields block tool use. Extra fields including approval flags are rejected. Simulated manager, lead and HR gates share one operator. A decision binds to the original run and inputs. Replays and obsolete versions are blocked.
- **Learning** — A reviewer verifies an original outcome, writes a note, sets the desired decision and authorizes revised policy text. Notes have no execution authority. The server tests the revised policy, inherited corrections and new expectation before review and again on publication. Failing proposals stay blocked. Reject a failed draft and re-propose from the current run. A stale proposal requires recompilation.
- **Console** — ui/app.tsx uses the HTTP API. React escapes source data. esbuild bundles only the browser entry.

## Optional model

No key means **Offline mode** using the deterministic parser. Copy .env.example to .env in this folder. Set NEURALOS_MODEL_KEY and NEURALOS_MODEL and optionally NEURALOS_MODEL_URL for a trusted HTTPS Chat Completions-compatible endpoint accepting JSON object output. Restart the server. The provider receives authorized source text and the contract at compilation, including correction proposals. Requests can incur charges. Keys remain server-side. The marketing environment is independent. A provider error never silently switches to offline mode.

## Agent interface

Use the separate agent token printed in the terminal or set a private high-entropy NEURALOS_AGENT_TOKEN. Never give an agent the reviewer link. Example for a separate Node ES module with the agent token in its environment after publishing a loan skill

```js
const headers = {Authorization: 'Bearer ' + process.env.NEURALOS_AGENT_TOKEN, 'Content-Type':'application/json'}
const base = 'http://127.0.0.1:4270/v1'
const get = async path => (await fetch(base + path,{headers})).json()
const skill = await get('/skills/equipment-loan')
const run = await (await fetch(base + '/simulations',{
  method:'POST',headers,body:JSON.stringify({
    id:skill.id, version:skill.version, tool:skill.allowedTools[0],
    input:{employee:'EMP-12',asset:'CAM-04',days:9,available:true}
  })
})).json()
console.log(await get('/simulations/' + run.id))
```

Refresh Simulation in the reviewer console, select the recorded run, then approve or decline. Poll the original ID again for the decision. Other IDs are internal-routing and employee-onboarding. GET /v1/schema returns the contract. Each POST creates a new request, so avoid automatic retries. Errors return an error string with HTTP 401, 403, 413, 415 or 422. A future MCP adapter can expose AgentPort retrieval, execution and polling while keeping approvals outside agent tools. This release includes no MCP server.

## Verification

```sh
npm test
npm run benchmark
npx playwright install chromium
npm run test:ui
```

See [verification notes](RESULTS.md). To opt into a paid synthetic model comparison run `node --env-file=.env tests/benchmark.ts --live`. This uses the configured provider for both raw prompts and draft generation. A provider or validation error aborts the run.

## Limits and next steps

One operator and one shared agent credential stand in for identity management. Local storage is plaintext. Someone with disk access can edit the ledger. Full snapshots target small demos. The audit log covers successful mutations, not every denied attempt. Only simulated outcomes are available. There are no real business side effects.

Before production add individual identities, role separation, retention, revocation, tenant isolation, tamper-evident events and pagination. Add independently verified multi-document reconciliation, larger blind evaluations and an explicit review process to retire obsolete regression expectations. Then integrate an authenticated MCP adapter.
