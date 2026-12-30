# Company Brain verification

- The strict build passed. The supplied v0.1 tests passed all 19 assertions. Node reported 20 passing tests with zero failures or skips.
- The Git reader fetched master at 25cedb9 and all nine selected file contents matched the pinned checkout. Repeated repository review produced the same four task IDs.
- Both browser suites passed in isolated workspaces. They exercised all three legacy workflows, task approval and automatic execution, download of an unsent draft, verification and proposing a note, PDF and DOCX extraction, document approval and mobile search.
- A live local qwen2.5-coder:7b test on the actual repository routed the Vite build and preview request to Engineering. The final unsent draft contained only package.json lines 8 and 9 as evidence. An earlier free-text attempt invented steps. The final system accepts only bounded selection indices and renders excerpts itself. This one live case is not a general accuracy estimate.
- The separate deterministic policy benchmark below was rerun unchanged. Cloud skill generation remains unverified.

# NeuralOS 0.2 verification

Local Windows run with Node 24.14.1, npm 11.11.0 and Playwright 1.61.1 using headless Chromium. No provider credentials or external business actions were used.

| Check | Observed result |
|---|---|
| npm run build | Strict TypeScript check and esbuild passed |
| Supplied v0.1 test.mjs | 19 assertions passed. Original loan suite 7/8 before and 8/8 after the correction |
| Node tests for v0.2 | 14 passed, 0 failed, 0 skipped |
| Browser flow | Passed on three workflows, including the loan correction, review gate, malicious source rejection, mobile navigation and audit log |
| Production entry smoke | Authenticated state, schema, static index and refusal to serve .env passed |

The original v0.1 regression includes a six-day expectation for the **corrected** policy. In the separate benchmark below, requests are scored against the policy that is actually active.

## Raw document comparison

Reproduce with `npm run benchmark`. Both paths receive equivalent cloned inputs. The offline comparator reads policy text per request using independent string and regular-expression checks. The compiled path uses the published skill through Workspace.execute. Expected labels are fixed separately in tests/benchmark.ts.

| Initial policy | Raw text | Compiled |
|---|---:|---:|
| Equipment loans | 7/7 | 7/7 |
| Internal routing | 5/5 | 5/5 |
| Employee onboarding | 4/4 | 4/4 |
| Total | 16/16 | 16/16 |

All 23 returned citations matched the expected document ID and exact text at the quoted line. This checks the citations returned, without assuming every decision needs the same number of citations. After lowering the threshold from seven days to five, both paths changed the six-day result from READY to MANAGER_REVIEW. The approved v1 record remained unchanged.

The small deterministic comparison showed no accuracy difference. The comparator has no review, publication or tool layer. This exercise does not measure accuracy on arbitrary documents, live model reliability, latency, cost or production performance.

## Boundary checks

The automated suite covers exact whitespace and version provenance, authorization, contradictory and malicious text, fabricated model facts and permissions, unapproved execution, unknown tools, forged approvals, per-run gate replay, stale publication, SQLite restart, failed and inherited regressions, agent HTTP isolation, and corrections for all three workflows. Model responses were injected in tests. The live provider and paid benchmark remain unverified. See README.md for commands.
