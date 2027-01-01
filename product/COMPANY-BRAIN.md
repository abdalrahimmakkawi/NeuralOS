# NeuralOS Company Brain

Run the Windows launcher **Start-NeuralOS.cmd** or use Node 24.14+, npm and Git from this folder with `npm ci --ignore-scripts`, `npm run build` and `npm start`. Use the terminal's private URL or open data/Open-NeuralOS.html. Keep that file private. Restarting rotates access. Run only one server for this workspace.

The local model is optional. Start Ollama on 127.0.0.1:11434 with qwen2.5-coder:7b installed to enable evidence selection. It operates separately from the optional cloud skill compiler in README.md. The Brain only calls the loopback model. Without Ollama the same workflow uses ranked extracts and templates.

## First run

1. **Company Brain** indexes nine files from the inspected public NeuralOS marketing commit 25cedb9 in a repository checkout. A standalone ZIP has no Git history. Use **Source library → Sync GitHub** and approve the staged files in that case. Sync is manual and reads the fixed public master branch into a separate ignored bare cache. It never checks out or runs source code.
2. **Review repository** performs four targeted checks against the active files. It proposes assigned work for missing test scripts, the setup key, the timed demo and the browser title when relevant. Rerunning reuses matching proposals. These checks concern the public marketing site, not the unpublished product code.
3. Try searching for “How do we build and preview the app with Vite?” Open a numbered result to inspect the source. Use the commit link to verify the exact line. File selection narrows retrieval. Search uses SQLite FTS5 prefix matching and relevance ranking, plus limited query expansion and filtering. Results are evidence candidates, not verified claims.
4. Choose a research brief, an email draft or a routing request. Inspect the team and evidence, then select **Approve & run**. A local worker claims the released task. It produces an extractive brief, an unsent mail artifact or an internal queue assignment. It does not implement the engineering change described in a routed request. No inbox or external team receives a message. Unrecognized or overlapping routes go to Triage.
5. Review the output before using it. Enter a verification note, verify and close, then optionally propose that note as private knowledge. It enters the library pending separate approval. A rejected or stale result cannot become knowledge this way.

## Source handling

The import form extracts text locally from PDFs with a text layer, DOCX, CSV, Markdown and plain text. Source coordinates refer to extracted lines. Review them because tables, reading order and whitespace can change. Scanned images need OCR. Size limits are 10 MB, 150 PDF pages, 200,000 characters and 12,000 indexed lines. Empty, punctuation-only and individual lines over 2,500 characters are omitted from the index. The known marketing demo example block is excluded. Other documents may contain misleading statements. Source titles identify private version streams. Only one version per stream can be current.

Approve changes explicitly. Withdrawing a source blocks execution and verification against that version. Historical work and contents are retained locally. A newly approved version does not retroactively erase exported files or invalidate downstream private notes. Git sync uses a fixed nine-file allowlist. If a tracked file disappears or exceeds limits, sync can fail without updating the existing index. Review and retire obsolete sources manually.

## Agent interface

Use the agent bearer token from the terminal, or configure NEURALOS_AGENT_TOKEN in the ignored .env before startup. The agent role is shared. Never supply the operator credential. HTTP POST /v1/brain accepts JSON. Each success wraps the result in a result property. The agent can search public GitHub sources, propose a task, request execution after release and retrieve agent tasks. Private source rows, the global board, releases and verification are operator-only. Keep agent task instructions free of sensitive data.

```js
const base = 'http://127.0.0.1:4270/v1'
const headers = { Authorization: 'Bearer ' + process.env.NEURALOS_AGENT_TOKEN, 'Content-Type': 'application/json' }
async function call(body) {
  const response = await fetch(base + '/brain', {method:'POST', headers, body:JSON.stringify(body)})
  const data = await response.json()
  if (!response.ok) throw Error(data.error)
  return data.result
}
const hits = await call({action:'search', query:'vite build'})
const request = {
  action:'submit', key:crypto.randomUUID(), request:'Identify the Vite build and preview scripts',
  kind:'Research brief', team:'Auto', useModel:false
}
const id = await call(request)
const task = await (await fetch(base + '/tasks/' + id, {headers})).json()
console.log(task.status)
```

Reuse the same key and payload on retries. A changed payload fails. Poll GET /v1/tasks/{id} after the reviewer releases it. The worker normally runs automatically. POST /v1/brain with `{action:'run',id}` may claim a released task before the worker, never a pending or completed one. A cancelled task discards late output. Interrupted running tasks are blocked on restart. The worker processes one task at a time. There is no external code executor, arbitrary shell tool, mail sender, push or deployment capability.

## Verification and operating limits

Run npm test, npm run benchmark, npm run test:ui with Playwright Chromium installed, and npm run test:local with the original Git checkout and running local model. Tests use temporary or in-memory databases. See RESULTS.md.

This is a single-machine system. Shared roles, plaintext local records and audit events, unbounded histories, a fixed repository and heuristic retrieval need further work before multi-user production use. Complete identity management, secrets storage, authorization per team, retention, backups, model evaluations and explicit external connector permissions before onboarding confidential data. The policy compiler and simulations remain a separate controlled workspace.
