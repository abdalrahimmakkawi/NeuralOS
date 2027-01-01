import { requireThat, type Query } from "./db.ts";
import { seal, decrypt } from "./keys.ts";
import type { Route } from "./managed.ts";

const route = (size: string, inputMax: number, outputMax: number): Route =>
  Object.freeze({
    model: "@cf/openai/gpt-oss-" + size,
    inputMax,
    outputMax,
    inputRate: 0,
    cachedRate: 0,
    outputRate: 0,
  });
export const cloudflareRoutes = Object.freeze({
  compile: route("120b", 12000, 4096),
  evidence: route("20b", 12000, 1536),
});
export const tokenPattern = /^[A-Za-z0-9_-]{30,512}$/;
export function cloudflareScope(account: string) {
  requireThat(
    /^[a-f0-9]{32}$/.test(account),
    500,
    "Invalid Workers AI account.",
  );
  return "NeuralOS:managed:cloudflare:v1:" + account;
}
export function cloudflareConfig(env: NodeJS.ProcessEnv, master: Buffer) {
  requireThat(
    env.MANAGED_MONTHLY_CENTS === "0",
    500,
    "Cloudflare Free requires a zero budget.",
  );
  const account = env.CLOUDFLARE_ACCOUNT_ID?.trim() ?? "";
  const token = env.CLOUDFLARE_API_TOKEN?.trim();
  delete env.CLOUDFLARE_API_TOKEN;
  if (!token && !env.MANAGED_SEALED_KEY) return;
  const scope = cloudflareScope(account);
  requireThat(
    !(token && env.MANAGED_SEALED_KEY),
    500,
    "Provide one Workers AI credential.",
  );
  const sealed = token ? seal(master, scope, token) : env.MANAGED_SEALED_KEY!;
  function key() {
    const raw = decrypt(master, scope, sealed);
    requireThat(tokenPattern.test(raw), 500, "Invalid Workers AI credential.");
    return raw;
  }
  key();
  return {
    key,
    routes: cloudflareRoutes,
    url:
      "https://api.cloudflare.com/client/v4/accounts/" +
      account +
      "/ai/v1/chat/completions",
  };
}

// Workers Free has one 10,000 Neuron allowance per UTC day. Reserve at
// rounded-up micro-Neuron rates per token. Keep 500 Neurons of headroom.
// https://developers.cloudflare.com/workers-ai/platform/pricing/
const rates = [
  { ...cloudflareRoutes.compile, input: 32000, output: 69000 },
  { ...cloudflareRoutes.evidence, input: 19000, output: 28000 },
];
export async function checkCloudflareCapacity(q: Query, route: Route) {
  const current = rates.find((r) => r.model === route.model);
  requireThat(current, 500);
  // Serialize both models across replicas. A rolling day is conservative
  // across midnight. Held and uncertain requests retain their full limit.
  await q("select pg_advisory_xact_lock(1347374163,2)");
  const [{ previous }] = await q(
    "select current_setting('neural.internal') as previous",
  );
  await q("select set_config('neural.internal','worker',true)");
  const rows = await q(
    `select model, count(*) filter(where status <> 'settled') as pending,
    coalesce(sum(input_tokens) filter(where status='settled'),0) as inputs,
    coalesce(sum(output_tokens) filter(where status='settled'),0) as outputs
    from neural.managed_calls where model in ($1,$2)
    and created > statement_timestamp() - interval '24 hours' group by model`,
    rates.map((r) => r.model),
  );
  await q("select set_config('neural.internal',$1,true)", [previous]);
  const maximum = (r: (typeof rates)[number]) =>
    r.inputMax * r.input + r.outputMax * r.output;
  let total = maximum(current);
  for (const row of rows) {
    const r = rates.find((r) => r.model === row.model)!;
    total +=
      Number(row.pending) * maximum(r) +
      Number(row.inputs) * r.input +
      Number(row.outputs) * r.output;
  }
  requireThat(
    Number.isSafeInteger(total) && total <= 9_500_000_000,
    429,
    "Cloudflare Free capacity reached. Retry later or select offline rules.",
  );
}
