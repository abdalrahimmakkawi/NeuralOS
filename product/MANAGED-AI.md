# NeuralOS Managed AI

## Default experience

Individual and team workspaces start with Managed AI. The [third migration](supabase/migrations/20261230171023_managed_ai.sql) upgrades the former offline default only if there is no recorded gateway selection. It preserves explicit offline, BYOK and private Ollama choices. Apply it after migrations 001 and 002 as described in [the runbook](SAAS.md). It does not change the separate local launcher.

Preview is the shipping configuration. The existing verified policy compiler and exact excerpts work locally on the server. There is no inference traffic, model token consumption or fabricated model output in preview. A request that explicitly requires model inference cannot be released in preview. Owners can select an alternative under Settings & billing. Selecting a different provider clears any previous BYOK or connector configuration.

## Allowances and hard stops

These are proposed monthly limits per workspace, shared by all members and agents, including trials. Managed cost is an included provider budget, not an additional subscriber charge.

| Plan | Attempts across providers | Managed input + output tokens | Managed cost |
| --- | ---: | ---: | ---: |
| Individual | 100 | 2,000,000 | $2 |
| Team | 500 | 10,000,000 | $10 |

Configure the plan limits using the *_AI, *_MANAGED_TOKENS and *_MANAGED_CENTS settings in [.env.cloud.example](.env.cloud.example). Zero tokens or zero cents disables managed requests for that plan. MANAGED_MONTHLY_CENTS is a separate hard ceiling across all workspaces sharing the database. The template sets it to zero. Use identical settings and synchronized clocks across instances. BYOK charges are external to the managed budget. All providers still share the attempt quota and the 10-per-minute workspace limit.

1. Authorize workspace membership or a released job. Check subscription, provider selection and revision. Server code selects the task route. An owner may request only the managed provider, with no model name, price, credentials or endpoint.
2. Lock the workspace and reserve the maximum possible token and dollar consumption in the same PostgreSQL transaction as the attempt counter. A conditional upsert serializes the global monthly spend across web servers and workers. No prompt leaves before commit. An insufficient balance fails with HTTP 429 for synchronous requests or blocks the queued job. No provider fallback or automatic paid retry occurs.
3. After receiving a validated usage report, replace the hold with the metered cost and release the unused amount, even if the generated JSON is subsequently rejected. Cached input receives the configured discount. Meter records retain IDs, timestamps, task, model and counters. They exclude prompts, results and keys.
4. Timeouts, missing usage, model mismatch, invalid counts and crashes leave the full hold in place. The UI includes these reservations. Reconcile held or uncertain rows against the provider before any manual adjustment. Never refund by age alone. Keep both the call row and platform aggregate consistent in one reviewed transaction. There is no automatic reconciliation service.
5. Accounting uses the UTC calendar month at reservation time. Late settlement adjusts the original month. Each route reserves the full model input window plus the capped output, so a call can be blocked with some allowance remaining. A compile reserves 403,000 tokens and $0.106. Evidence selection reserves 400,512 tokens and $0.0202048. These are conservative ceilings, not expected costs.

## Routing and extension

The [server registry](server/cloud/managed.ts) routes compilation and corrections to [GPT-5 mini](https://developers.openai.com/api/docs/models/gpt-5-mini) and evidence selection to [GPT-5 nano](https://developers.openai.com/api/docs/models/gpt-5-nano). The planned OpenAI adapter pins versioned model IDs, uses text-only JSON [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create/), sets output caps, disables storage, and uses a 35-second timeout. Source data cannot choose tools or grant privileges. The existing validator and human review gates still apply.

Rates use integer billionths of a US dollar per token. The configured input, cached input and output rates per million tokens are $0.25 / $0.025 / $2 for compilation and $0.05 / $0.005 / $0.40 for evidence. Check current pricing, tier, regional premiums, model support and context bounds before any activation. The hard stops enforce the configured rate card at the gateway. They cannot control external charges, price changes, taxes or other applications using a provider credential.

For a future fine-tuned NeuralOS model, implement the exported Inference interface and supply a Managed object at server startup. Define a pinned Route per purpose with audited maximum input, enforced output cap and rates. Return the exact model ID, input, cached and output token counts and JSON content. Use the supplied AbortSignal and a trusted server-only transport. The same budget transactions and validation apply. Re-run the managed tests and all policy regressions before changing the registry. No customer data is used for training.

## Operator controls

Keep MANAGED_MODE=preview and leave MANAGED_SEALED_KEY unset until explicit approval. No subscriber action, invitation, Stripe event or paid plan can turn on managed network access. Existing optional BYOK and private Ollama remain independent.

After separate approval only, verify the model and cost assumptions, authorize the data processor, notify existing workspaces and validate isolation on staging. Use a dedicated provider project and restrict the key. Supply KEY_ENCRYPTION_KEY from the server secret manager. Pipe the provider secret from a trusted secret manager to `npm run --silent seal:managed` in product/. The tool accepts standard input and prints AES-256-GCM ciphertext bound to the managed provider. Save only that ciphertext as MANAGED_SEALED_KEY. Never paste plaintext in shell arguments, configuration files or logs. Re-seal when rotating the encryption key and also migrate existing BYOK values.

An explicitly approved deployment requires MANAGED_MODE=approved, the scoped ciphertext and a positive MANAGED_MONTHLY_CENTS. Missing or invalid activation settings fail closed. Switch every instance back to preview and revoke the provider key to stop paid traffic. Review existing holds after in-flight calls finish. Stripe remains test-only.

## Verification

Run `npm run build:production`, `npm test` and `npm run test:cloud-ui` from product/. The [managed tests](tests/managed.test.ts) inject a mock inference adapter and a simulated HTTP transport. They exercise the real SQL policies in PGlite, overlap requests while funds are held and check both workspace and platform denial. A real multi-connection PostgreSQL load test, paid-provider integration and hosted deployment remain unverified.
