import { groqKey, groqRoutes, checkFreeCapacity } from "./groq.ts";
import {
  cloudflareConfig,
  cloudflareRoutes,
  checkCloudflareCapacity,
} from "./cloudflare.ts";
import { boundedJSON } from "../response.ts";
import { z } from "zod";
import {
  audit,
  requireThat,
  Problem,
  type DB,
  type Limits,
  type Query,
  type Space,
} from "./db.ts";
import { decrypt } from "./keys.ts";
import type { Generate } from "../compiler.ts";

type Prompt = Parameters<Generate>[0];
export type Purpose = "compile" | "evidence";
// Integer nano-USD per token. The input ceiling covers the entire context,
// including message framing. No estimates based on prompt character counts.
export type Route = Readonly<{
  model: string;
  inputMax: number;
  outputMax: number;
  inputRate: number;
  cachedRate: number;
  outputRate: number;
}>;
export type Inference = (
  prompt: Prompt,
  route: Route,
  signal: AbortSignal,
) => Promise<{
  model: string;
  input: number;
  cached: number;
  output: number;
  content: string;
}>;
export type Managed = {
  provider?: "groq-free" | "cloudflare-free";
  routes: Readonly<Record<Purpose, Route>>;
  infer: Inference;
  monthlyCents: number;
};
export const routes: Managed["routes"] = {
  compile: {
    model: "gpt-5-mini-2025-08-07",
    inputMax: 400000,
    outputMax: 3000,
    inputRate: 250,
    cachedRate: 25,
    outputRate: 2000,
  },
  evidence: {
    model: "gpt-5-nano-2025-08-07",
    inputMax: 400000,
    outputMax: 512,
    inputRate: 50,
    cachedRate: 5,
    outputRate: 400,
  },
};
function isFree(m: Managed) {
  return (
    m.monthlyCents === 0 &&
    ((m.provider === "groq-free" && m.routes === groqRoutes) ||
      (m.provider === "cloudflare-free" && m.routes === cloudflareRoutes))
  );
}
const chatCompletion = z.object({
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
export const credentialScope = "NeuralOS:managed:openai:v1";
export function configuredManaged(
  env: NodeJS.ProcessEnv,
  master: Buffer,
  transport: typeof fetch = fetch,
): Managed | undefined {
  const provider = env.MANAGED_MODE;
  if (provider === "cloudflare-free" || provider === "groq-free") {
    const cf = provider === "cloudflare-free";
    const config = cf
      ? cloudflareConfig(env, master)
      : {
          key: groqKey(env, master),
          routes: groqRoutes,
          url: "https://api.groq.com/openai/v1/chat/completions",
        };
    if (!config?.key) return;
    const { key, routes, url } = config;
    return {
      provider,
      monthlyCents: 0,
      routes,
      async infer(prompt, route, signal) {
        requireThat(Object.values(routes).includes(route), 500);
        const r = await transport(url, {
          method: "POST",
          redirect: "error",
          signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + key(),
          },
          body: JSON.stringify({
            model: route.model,
            stream: false,
            ...(cf
              ? { max_tokens: route.outputMax }
              : {
                  reasoning_effort: "low",
                  include_reasoning: false,
                  max_completion_tokens: route.outputMax,
                }),
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: prompt.system },
              { role: "user", content: prompt.data },
            ],
          }),
        });
        requireThat(r.ok, r.status === 429 ? 429 : 502);
        const { model, usage, choices } = chatCompletion.parse(
          await boundedJSON(r),
        );
        requireThat(
          model === route.model &&
            usage.total_tokens ===
              usage.prompt_tokens + usage.completion_tokens,
          502,
        );
        return {
          model,
          input: usage.prompt_tokens,
          output: usage.completion_tokens,
          cached: 0,
          content: choices[0].message.content,
        };
      },
    };
  }
  if (!env.MANAGED_MODE || env.MANAGED_MODE === "preview") return;
  requireThat(
    env.MANAGED_MODE === "approved" && env.MANAGED_SEALED_KEY,
    500,
    "Managed AI approval and sealed credential required.",
  );
  const monthlyCents = z.coerce
    .number()
    .int()
    .positive()
    .max(10000000)
    .parse(env.MANAGED_MONTHLY_CENTS);
  const sealed = env.MANAGED_SEALED_KEY;
  const read = () =>
    z
      .string()
      .regex(/^sk-[\w-]{16,500}$/)
      .parse(decrypt(master, credentialScope, sealed));
  read();
  return {
    monthlyCents,
    routes,
    async infer(prompt, route, signal) {
      const response = await transport(
        "https://api.openai.com/v1/chat/completions",
        {
          method: "POST",
          redirect: "error",
          signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + read(),
          },
          body: JSON.stringify({
            model: route.model,
            max_completion_tokens: route.outputMax,
            reasoning_effort: "minimal",
            response_format: { type: "json_object" },
            store: false,
            service_tier: "default",
            messages: [
              { role: "system", content: prompt.system },
              { role: "user", content: prompt.data },
            ],
          }),
        },
      );
      requireThat(response.ok, 502);
      const result = z
        .object({
          model: z.string(),
          choices: z
            .array(z.object({ message: z.object({ content: z.string() }) }))
            .length(1),
          usage: z.object({
            prompt_tokens: z.number(),
            completion_tokens: z.number(),
            total_tokens: z.number(),
            prompt_tokens_details: z
              .object({ cached_tokens: z.number() })
              .optional(),
          }),
        })
        .parse(await boundedJSON(response));
      const usage = result.usage;
      requireThat(
        usage.total_tokens === usage.prompt_tokens + usage.completion_tokens,
        502,
      );
      return {
        model: result.model,
        input: usage.prompt_tokens,
        output: usage.completion_tokens,
        cached: usage.prompt_tokens_details?.cached_tokens ?? 0,
        content: result.choices[0].message.content,
      };
    },
  };
}

export async function managedUsage(q: Query, id: string, period: string) {
  const [row] = await q(
    `select
    coalesce(sum(tokens),0) as tokens,coalesce(sum(nanos),0) as nanos,
    coalesce(sum(input_tokens),0) as input,coalesce(sum(output_tokens),0) as output,
    coalesce(sum(cached_tokens),0) as cached,
    coalesce(sum(tokens) filter(where status!='settled'),0) as reserved,
    coalesce(sum(nanos) filter(where status!='settled'),0) as reserved_nanos,
    count(*) filter(where status='uncertain') as uncertain
    from neural.managed_calls where workspace=$1 and period=$2`,
    [id, period],
  );
  return {
    tokens: Number(row.tokens),
    nanos: Number(row.nanos),
    input: Number(row.input),
    output: Number(row.output),
    cached: Number(row.cached),
    reserved: Number(row.reserved),
    reservedNanos: Number(row.reserved_nanos),
    uncertain: Number(row.uncertain),
  };
}
const cent = 10_000_000;
function cost(r: Route, input: number, cached: number, output: number) {
  const n =
    (input - cached) * r.inputRate +
    cached * r.cachedRate +
    output * r.outputRate;
  requireThat(Number.isSafeInteger(n) && n >= 0, 500);
  return n;
}
type Hold = {
  id: string;
  period: string;
  workspace: string;
  route: Route;
  nanos: number;
  purpose: Purpose;
  member?: string;
};
// Called with the authorized workspace row locked and the attempt quota charged
// in this same transaction. Do not send a prompt until the commit succeeds.
export async function reserve(
  q: Query,
  s: Space,
  limits: Limits,
  managed: Managed,
  purpose: Purpose,
  period: string,
  actor: string | null,
): Promise<Hold> {
  requireThat(actor && s.members[actor], 403);
  const route = managed.routes[purpose];
  const tokens = route.inputMax + route.outputMax;
  const free = isFree(managed);
  requireThat(
    free ||
      ([
        route.inputMax,
        route.outputMax,
        route.inputRate,
        route.outputRate,
        managed.monthlyCents,
      ].every((v) => Number.isSafeInteger(v) && v > 0) &&
        Number.isSafeInteger(route.cachedRate) &&
        route.cachedRate >= 0 &&
        route.cachedRate <= route.inputRate),
    500,
  );
  const nanos = cost(route, route.inputMax, 0, route.outputMax);
  const used = await managedUsage(q, s.id, period);
  requireThat(
    used.tokens + tokens <= limits.tokens,
    429,
    "Insufficient managed token budget for this request.",
  );
  requireThat(
    used.nanos + nanos <= limits.managedCents * cent,
    429,
    "Managed AI spending limit reached.",
  );
  // Lock order is workspace, member, then provider. Failed calls retain the
  // same worst-case reservation on both the member and workspace ledgers.
  if (s.plan === "team") {
    requireThat(
      tokens <= limits.memberTokens,
      429,
      "Member token budget exhausted.",
    );
    const rows = await q(
      `insert into neural.usage as u(workspace,period,metric,count)
    values($1,$2,$3,$4) on conflict(workspace,period,metric) do update
    set count=u.count+excluded.count where u.count+excluded.count <= $5 returning count`,
      [s.id, period, "member-tokens:" + actor, tokens, limits.memberTokens],
    );
    requireThat(rows.length === 1, 429, "Member token budget exhausted.");
  }
  if (free) {
    if (managed.provider === "cloudflare-free")
      await checkCloudflareCapacity(q, route);
    else await checkFreeCapacity(q, route);
  }
  const [{ id }] = await q(
    `insert into neural.managed_calls(workspace,period,purpose,model,tokens,nanos)
    values($1,$2,$3,$4,$5,$6) returning id`,
    [s.id, period, purpose, route.model, tokens, nanos],
  );
  if (free)
    return {
      id,
      workspace: s.id,
      period,
      route,
      nanos,
      purpose,
      member: s.plan === "team" ? actor : undefined,
    };
  const ceiling = managed.monthlyCents * cent;
  requireThat(nanos <= ceiling, 429, "Managed AI capacity exhausted.");
  // Elevate only for the shared counter. No user-supplied SQL or tenant data.
  const [{ previous }] = await q(
    "select current_setting('neural.internal') as previous",
  );
  await q("select set_config('neural.internal','worker',true)");
  const total = await q(
    `insert into neural.managed_total as m(period,nanos) values($1,$2)
    on conflict(period) do update set nanos=m.nanos+excluded.nanos
    where m.nanos+excluded.nanos<=$3 returning period`,
    [period, nanos, ceiling],
  );
  await q("select set_config('neural.internal',$1,true)", [previous]);
  requireThat(total.length, 429, "Managed AI capacity exhausted.");
  return {
    id,
    workspace: s.id,
    period,
    route,
    nanos,
    purpose,
    member: s.plan === "team" ? actor : undefined,
  };
}

export async function runManaged(
  db: DB,
  managed: Managed,
  h: Hold,
  prompt: Prompt,
  actor: string,
) {
  const { route: r } = h;
  try {
    const result = await managed.infer(prompt, r, AbortSignal.timeout(35000));
    const { input, cached, output } = result;
    requireThat(
      result.model === r.model &&
        [input, cached, output].every(Number.isSafeInteger) &&
        input > 0 &&
        input <= r.inputMax &&
        cached >= 0 &&
        cached <= input &&
        output >= 0 &&
        output <= r.outputMax,
      502,
    );
    const nanos = cost(r, input, cached, output);
    await db.tx(null, async (q) => {
      const updated = await q(
        `update neural.managed_calls set status='settled',input_tokens=$3,cached_tokens=$4,
        output_tokens=$5,tokens=$6,nanos=$7 where workspace=$1 and id=$2 and status='held' returning id`,
        [h.workspace, h.id, input, cached, output, input + output, nanos],
      );
      requireThat(updated.length === 1, 500);
      if (h.member) {
        const refunded = await q(
          "update neural.usage set count=count-$4 where workspace=$1 and period=$2 and metric=$3 returning count",
          [
            h.workspace,
            h.period,
            "member-tokens:" + h.member,
            r.inputMax + r.outputMax - input - output,
          ],
        );
        requireThat(refunded.length === 1, 500);
      }
      if (!isFree(managed)) {
        const adjusted = await q(
          "update neural.managed_total set nanos=nanos-$2 where period=$1 returning period",
          [h.period, h.nanos - nanos],
        );
        requireThat(adjusted.length === 1, 500);
      }
      await audit(
        q,
        h.workspace,
        actor,
        `Managed AI · ${h.purpose} · ${r.model} · ${input} in / ${output} out · ${nanos} nano-USD`,
      );
    });
    // Bill reported usage even if downstream validation rejects the answer.
    return JSON.parse(result.content) as unknown;
  } catch (error) {
    await db.tx(null, async (q) => {
      const rows = await q(
        "update neural.managed_calls set status='uncertain' where workspace=$1 and id=$2 and status='held' returning id",
        [h.workspace, h.id],
      );
      await audit(
        q,
        h.workspace,
        actor,
        rows.length
          ? "Managed AI · usage unconfirmed, reservation retained"
          : "Managed AI · invalid model output",
      );
    });
    if (error instanceof Problem && error.status === 429)
      throw new Problem(
        429,
        "Managed AI rate limit reached. Retry later or select offline rules.",
      );
    throw new Problem(
      502,
      "Managed AI request failed. Check usage before retrying.",
    );
  }
}
