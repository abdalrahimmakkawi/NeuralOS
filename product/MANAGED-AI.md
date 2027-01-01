# NeuralOS Managed AI

## Default experience

Individual and team workspaces start with Managed AI. The [third migration](supabase/migrations/20261230171023_managed_ai.sql) upgrades the former offline default only if there is no recorded gateway selection. It preserves explicit offline, BYOK and private Ollama choices. Apply it after migrations 001 and 002 as described in [the runbook](SAAS.md). It does not change the separate local launcher.

Preview is the shipping configuration. The existing verified policy compiler and exact excerpts work locally on the server. There is no inference traffic, model token consumption or fabricated model output in preview. A request that explicitly requires model inference cannot be released in preview. Owners can select an alternative under Settings & billing. Selecting a different provider clears any previous BYOK or connector configuration.

## Cloudflare Workers AI Free

Staging uses the Workers AI [hosted chat endpoint](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/). The existing Render service calls Cloudflare directly. There is no Worker deployment, model upload, local inference server or GPU rental. The hosted 20B model replaces the role of the smaller local model for managed workspaces. Existing explicit provider choices are preserved.

1. Verify the target account is on **Workers Free**. Do not enable Workers Paid. The API token does not certify the billing plan. Choose an account where other workloads cannot exhaust the same quota.
2. In the [Workers AI dashboard](https://dash.cloudflare.com/?to=/:account/ai/workers-ai), use the [Workers AI token template](https://developers.cloudflare.com/workers-ai/get-started/rest-api/) scoped only to that account with Workers AI Read and Edit. Do not use a global API key.
3. In Render set MANAGED_MODE=cloudflare-free, MANAGED_MONTHLY_CENTS=0 and CLOUDFLARE_ACCOUNT_ID. Supply CLOUDFLARE_API_TOKEN as a Render secret. Alternatively pipe the token to server/seal-managed.ts with that mode, account ID and KEY_ENCRYPTION_KEY and supply only the resulting MANAGED_SEALED_KEY ciphertext. Remove any old provider credential. Save and deploy. No subscriber credentials or database migration are needed.
4. Verify /readyz reports managed=cloudflare-free. This only verifies configuration. Without credentials the app remains in preview. In a synthetic workspace compile the equipment-loan policy and check the unapproved draft and its citations. Submit a related agent evidence request and release it. Verify the returned source indices and the workspace audit entries for both models with nonzero usage. A configuration check or a simulated response cannot substitute for this live test.
5. For rollback set MANAGED_MODE=preview, remove the credential, deploy and revoke the token in Cloudflare.

Skill drafts send the selected procedure to @cf/openai/gpt-oss-120b. Evidence selection sends the task and selected excerpts to @cf/openai/gpt-oss-20b. Verify data sharing permissions before using organizational material. Only use synthetic examples on staging. Offline rules are available explicitly. Provider errors cannot trigger paid fallback or local inference.

[Cloudflare pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) gives Workers Free accounts 10,000 Neurons per UTC day. NeuralOS reserves at rounded-up model rates against a shared rolling 24-hour limit of 9,500 Neurons, including unresolved attempts. That conservative estimate covers this database only. Cloudflare enforces the final account limit and can reject requests sooner. Workspace token and attempt caps still apply. Review rates before any model change.

## Hosted GPT-OSS on Groq Free

Only use a dedicated [Free organization](https://console.groq.com/docs/billing-faqs) without a payment method or upgrade. NeuralOS cannot infer billing tier from a key. A paid key could incur charges despite the zero-cost accounting here. Never reuse this key for other applications. Revoke it before any tier change.

1. Set MANAGED_MODE=groq-free and MANAGED_MONTHLY_CENTS=0 on the backend. Without a key, the service remains in preview.
2. Create a [Groq API key](https://console.groq.com/keys) in that Free organization. Add GROQ_FREE_API_KEY privately to the Render environment and choose Save and deploy. The server seals it at startup and deletes its process environment copy. Alternatively, pipe it into server/seal-managed.ts with the same mode and master key, then set only MANAGED_SEALED_KEY. Keep credentials out of chat, files, logs, browsers used by subscribers and Git.
3. Check /readyz for managed=groq-free. This reports configuration only. Verify with a synthetic procedure and evidence request, checking both usage records and citations. To disable, remove the key, set MANAGED_MODE=preview and redeploy. Revoke the credential at Groq.

Managed skill drafting sends procedure text to openai/gpt-oss-120b. Evidence selection sends the task and selected excerpts to openai/gpt-oss-20b. Use synthetic data on staging. Both models run on Groq infrastructure. No local Ollama process or model download is needed. Offline rules, private Ollama and BYOK remain separate choices.

The server reserves against [shared Groq limits](https://console.groq.com/docs/rate-limits) per model across all workspaces in the database. It applies rolling caps of 10 requests and 8,000 tokens per minute and 100 requests and 200,000 tokens per day. A large reservation can block the next call for one minute. Provider limits may vary. Errors and ambiguous usage retain the reservation. Requests never spill to paid inference. Plan attempt and token caps still apply. Free routes record zero cents.

## Allowances and hard stops

These are proposed monthly limits per workspace, shared by all members and agents, including trials. Managed cost is an included provider budget, not an additional subscriber charge.

| Plan | Attempts across providers | Managed input + output tokens | Managed cost |
| --- | ---: | ---: | ---: |
| Individual | 100 | 2,000,000 | $2 |
| Team | 500 | 10,000,000 | $10 |

Configure the plan limits using the *_AI, *_MANAGED_TOKENS and *_MANAGED_CENTS settings in [.env.cloud.example](.env.cloud.example). Zero tokens disables managed requests for that plan. Zero cents blocks positive-cost routes. MANAGED_MONTHLY_CENTS is a separate hard ceiling across all workspaces sharing the database. The template sets it to zero. Use identical settings and synchronized clocks across instances. BYOK charges are external to the managed budget. All providers still share the attempt quota and the 10-per-minute workspace limit.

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
