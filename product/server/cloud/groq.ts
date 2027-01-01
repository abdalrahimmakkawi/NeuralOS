import { z } from "zod";
import { requireThat, type Query } from "./db.ts";
import { seal, decrypt } from "./keys.ts";
import type { Managed, Route } from "./managed.ts";

export const groqScope = "NeuralOS:managed:groq-free:v1";
const freeRoute = (model: string, inputMax: number, outputMax: number): Route =>
  Object.freeze({
    model,
    inputMax,
    outputMax,
    inputRate: 0,
    cachedRate: 0,
    outputRate: 0,
  });
export const groqRoutes = Object.freeze({
  compile: freeRoute("openai/gpt-oss-120b", 5250, 2600),
  evidence: freeRoute("openai/gpt-oss-20b", 6200, 768),
});

// Use a dedicated Free organization. The provider controls the account tier.
// Render encrypts secrets at rest. Seal the injected key immediately and drop
// the environment copy. A pre-sealed value is supported for secret managers.
export function groqKey(env: NodeJS.ProcessEnv, master: Buffer) {
  requireThat(
    env.MANAGED_MONTHLY_CENTS === "0",
    500,
    "Groq Free requires a zero budget.",
  );
  const key = env.GROQ_FREE_API_KEY?.trim();
  delete env.GROQ_FREE_API_KEY;
  requireThat(
    !(key && env.MANAGED_SEALED_KEY),
    500,
    "Provide one Groq credential.",
  );
  const sealed = key ? seal(master, groqScope, key) : env.MANAGED_SEALED_KEY;
  if (!sealed) return;
  const read = () => {
    const value = decrypt(master, groqScope, sealed);
    requireThat(
      /^gsk_[A-Za-z0-9_-]{20,500}$/.test(value),
      500,
      "Invalid Groq credential.",
    );
    return value;
  };
  read();
  return read;
}

// One rolling allowance per model across all replicas and tenants. Serialize
// reservations only, never network calls. Read counters only under worker scope.
export async function checkFreeCapacity(q: Query, route: Route) {
  const index = Object.values(groqRoutes).indexOf(route);
  requireThat(index >= 0, 500);
  await q("select pg_advisory_xact_lock(1347374163,$1::int)", [index]);
  const [{ previous }] = await q(
    "select current_setting('neural.internal') as previous",
  );
  await q("select set_config('neural.internal','worker',true)");
  const [usage] = await q(
    `select count(*) as day_calls,coalesce(sum(tokens),0) as day_tokens,
 count(*) filter (where created>statement_timestamp()-interval '1 minute') as minute_calls,
 coalesce(sum(tokens) filter (where created>statement_timestamp()-interval '1 minute'),0) as minute_tokens
 from neural.managed_calls where model=$1 and created>statement_timestamp()-interval '24 hours'`,
    [route.model],
  );
  await q("select set_config('neural.internal',$1,true)", [previous]);
  const tokens = route.inputMax + route.outputMax;
  requireThat(
    Number(usage.day_calls) < 100 &&
      Number(usage.day_tokens) + tokens <= 200000 &&
      Number(usage.minute_calls) < 10 &&
      Number(usage.minute_tokens) + tokens <= 8000,
    429,
    "Groq Free capacity reached. Retry later or select offline rules.",
  );
}
export function isFree(managed: Managed) {
  return (
    managed.provider === "groq-free" &&
    managed.routes === groqRoutes &&
    managed.monthlyCents === 0
  );
}
export const groqCompletion = z.object({
  model: z.string(),
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string() }),
        finish_reason: z.literal("stop"),
      }),
    )
    .length(1),
  usage: z.object({
    prompt_tokens: z.number().int().positive(),
    completion_tokens: z.number().int().nonnegative(),
    total_tokens: z.number().int().positive(),
  }),
});
