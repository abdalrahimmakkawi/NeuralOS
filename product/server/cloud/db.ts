import { Pool } from "pg";
import { z } from "zod";
import { requireThat } from "./errors.ts";
export { Problem, requireThat } from "./errors.ts";
export type User = { id: string; email: string };
export type Role = "owner" | "admin" | "member";
export type Plan = "individual" | "team";
export type Gateway = {
  provider: "managed" | "offline" | "openai" | "ollama" | "mock";
  model: string;
  sealed?: string;
};
export type Space = {
  id: string;
  owner_id: string;
  name: string;
  plan: Plan;
  members: Record<string, { email: string; role: Role }>;
  gateway: Gateway;
  connector_hash: string | null;
  state: any;
  revision: number;
  trial_until: Date;
  paid_until: Date | null;
  subscription: string | null;
};
export type Query = (sql: string, args?: unknown[]) => Promise<any[]>;
export type DB = {
  tx: <T>(actor: string | null, run: (q: Query) => Promise<T>) => Promise<T>;
};
export async function context(q: Query, actor: string | null) {
  await q("set local role neural_runtime");
  await q(
    "select set_config('neural.actor',$1,true),set_config('neural.internal',$2,true)",
    [actor ?? "", actor === null ? "worker" : ""],
  );
}
export function database(url: string, ca?: string) {
  const parsed = new URL(url);
  requireThat(
    ![...parsed.searchParams.keys()].some((k) => k.startsWith("ssl")) &&
      decodeURIComponent(parsed.username).split(".")[0] === "neural_login",
    500,
    "Use a dedicated runtime login without SSL overrides.",
  );
  const pool = new Pool({
    connectionString: url,
    max: 6,
    connectionTimeoutMillis: 8000,
    statement_timeout: 15000,
    ssl: { rejectUnauthorized: true, ca: ca?.replaceAll("\\n", "\n") },
  });
  pool.on("error", () => console.error("Idle database connection failed"));
  const db: DB = {
    async tx(actor, run) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const q: Query = async (sql, args) =>
          (await client.query(sql, args)).rows;
        await context(q, actor);
        const value = await run(q);
        await client.query("commit");
        return value;
      } catch (e) {
        await client.query("rollback").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
  };
  return db;
}
export async function space(
  q: Query,
  id: string,
  lock = false,
): Promise<Space> {
  const [s] = await q(
    "select * from neural.spaces where id=$1" + (lock ? " for update" : ""),
    [z.uuid().parse(id)],
  );
  requireThat(s, 403, "Workspace unavailable.");
  return s;
}
export function role(s: Space, u: User) {
  const m = s.members[u.id];
  requireThat(m);
  return m.role;
}
export function entitled(s: Space) {
  requireThat(
    Math.max(
      +new Date(s.trial_until),
      s.paid_until ? +new Date(s.paid_until) : 0,
    ) > Date.now(),
    402,
    "Subscription required.",
  );
}
export type Limits = {
  memberTokens: number;
  tokens: number;
  managedCents: number;
  seats: number;
  ai: number;
  runs: number;
  cents: number;
};
export type Plans = Record<Plan, Limits>;
export function plans(e: NodeJS.ProcessEnv): Plans {
  const n = (v: string | undefined, d: number) =>
    z.coerce
      .number()
      .int()
      .positive()
      .max(1000000)
      .parse(v ?? d);
  const tokens = (v: string | undefined, d: number) =>
    z.coerce
      .number()
      .int()
      .nonnegative()
      .max(1_000_000_000)
      .parse(v ?? d);
  const budget = (v: string | undefined, d: number) =>
    z.coerce
      .number()
      .int()
      .nonnegative()
      .max(1_000_000)
      .parse(v ?? d);
  return {
    individual: {
      seats: 1,
      memberTokens: tokens(e.INDIVIDUAL_MANAGED_TOKENS, 2_000_000),
      tokens: tokens(e.INDIVIDUAL_MANAGED_TOKENS, 2_000_000),
      managedCents: budget(e.INDIVIDUAL_MANAGED_CENTS, 200),
      ai: n(e.INDIVIDUAL_AI, 100),
      runs: n(e.INDIVIDUAL_RUNS, 500),
      cents: n(e.INDIVIDUAL_CENTS, 1900),
    },
    team: {
      seats: n(e.TEAM_SEATS, 5),
      memberTokens: Math.min(
        tokens(e.TEAM_MEMBER_TOKENS, 2_000_000),
        tokens(e.TEAM_MANAGED_TOKENS, 10_000_000),
      ),
      tokens: tokens(e.TEAM_MANAGED_TOKENS, 10_000_000),
      managedCents: budget(e.TEAM_MANAGED_CENTS, 1000),
      ai: n(e.TEAM_AI, 500),
      runs: n(e.TEAM_RUNS, 2500),
      cents: n(e.TEAM_CENTS, 7900),
    },
  };
}
export const month = () => new Date().toISOString().slice(0, 7);
export async function charge(
  q: Query,
  id: string,
  metric: string,
  max: number,
  period = month(),
) {
  const rows = await q(
    "insert into neural.usage as u(workspace,metric,period,count) values($1,$2,$3,1) on conflict(workspace,period,metric) do update set count=u.count+1 where u.count<$4 returning count",
    [id, metric, period, max],
  );
  requireThat(rows.length, 429, "Usage limit reached for " + metric + ".");
}
export async function audit(
  q: Query,
  id: string,
  actor: string,
  event: string,
) {
  await q("insert into neural.audit(workspace,actor,event) values($1,$2,$3)", [
    id,
    actor,
    event,
  ]);
}
