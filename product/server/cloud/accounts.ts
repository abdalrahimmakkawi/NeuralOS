import { managedUsage } from "./managed.ts";
import { z } from "zod";
import { AI, secret, hash } from "./ai.ts";
import {
  space,
  entitled,
  requireThat,
  month,
  role,
  audit,
  charge,
  type User,
  type Space,
} from "./db.ts";
const id = z.uuid();
const cmd = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("create"),
    name: z.string().trim().min(1).max(80),
    plan: z.enum(["individual", "team"]),
  }),
  z.strictObject({
    action: z.literal("invite"),
    email: z.email(),
    role: z.enum(["admin", "member"]),
  }),
  z.strictObject({
    action: z.literal("accept"),
    code: z.string().min(40).max(64),
  }),
  z.strictObject({ action: z.literal("remove"), user: id }),
  z.strictObject({ action: z.literal("gateway"), config: z.unknown() }),
  z.strictObject({ action: z.literal("pair") }),
  z.strictObject({ action: z.literal("unpair") }),
  z.strictObject({ action: z.literal("checkout") }),
]);
export class Accounts {
  ai: AI;
  checkout?: (s: Space) => Promise<unknown>;
  constructor(ai: AI, checkout?: (s: Space) => Promise<unknown>) {
    this.ai = ai;
    this.checkout = checkout;
  }
  async handle(u: User, wid: string, raw?: unknown) {
    const ai = this.ai;
    if (raw === undefined)
      return ai.db.tx(u.id, async (q) => {
        const list = await q(
          "select id,name,plan from neural.spaces order by created",
        );
        if (!wid) return { list, plans: ai.plans, managedActive: !!ai.managed };
        const s = await space(q, wid);
        const period = month();
        const counters = await q(
          "select metric,count from neural.usage where workspace=$1 and period=$2",
          [wid, period],
        );
        return {
          list,
          plans: ai.plans,
          managedActive: !!ai.managed,
          managedProvider: ai.managed?.provider,
          managed: await managedUsage(q, s.id, period),
          role: role(s, u),
          members: s.members,
          provider: s.gateway.provider,
          model: s.gateway.model,
          paired: !!s.connector_hash,
          models: ai.models,
          checkout: !!this.checkout,
          trial: s.trial_until,
          paid: s.paid_until,
          memberTokens:
            counters.find((r) => r.metric === "member-tokens:" + u.id)?.count ??
            0,
          usage: Object.fromEntries(
            counters
              .filter((r) => !r.metric.startsWith("member-tokens:"))
              .map((r) => [r.metric, r.count]),
          ),
        };
      });
    const c = cmd.parse(raw);
    if (c.action === "accept")
      return ai.db.tx(null, async (q) => {
        const digest = hash(c.code);
        const [invite] = await q(
          "select workspace from neural.invites where digest=$1 and email=$2 and expires>now()",
          [digest, u.email],
        );
        requireThat(invite, 403, "Invitation invalid or expired.");
        const s = await space(q, invite.workspace, true);
        entitled(s);
        const [entry] = await q(
          "delete from neural.invites where workspace=$1 and digest=$2 and email=$3 and expires>now() returning role",
          [s.id, digest, u.email],
        );
        requireThat(
          entry &&
            s.plan === "team" &&
            !s.members[u.id] &&
            Object.keys(s.members).length < ai.plans.team.seats,
          409,
          "No seat available or invite already redeemed.",
        );
        s.members[u.id] = { role: entry.role, email: u.email };
        await q(
          "update neural.spaces set members=$2,revision=revision+1 where id=$1",
          [s.id, s.members],
        );
        await audit(q, s.id, u.id, "joined team");
        return { id: s.id };
      });
    if (c.action === "checkout") {
      const s = await ai.db.tx(u.id, (q) => space(q, wid));
      requireThat(role(s, u) === "owner" && this.checkout);
      return this.checkout(s);
    }
    return ai.db.tx(u.id, async (q) => {
      if (c.action === "create") {
        const [row] = await q(
          "insert into neural.spaces(name,plan,owner_id,members) values($1,$2,$3,$4) on conflict do nothing returning id",
          [c.name, c.plan, u.id, { [u.id]: { email: u.email, role: "owner" } }],
        );
        requireThat(row, 409, "You already own a workspace on that plan.");
        await audit(q, row.id, u.id, "created " + c.plan);
        return { id: row.id };
      }
      const s = await space(q, wid, true),
        r = role(s, u);
      requireThat(
        r === "owner" ||
          (r === "admin" && c.action === "invite" && c.role === "member"),
      );
      let code;
      if (c.action === "invite") {
        entitled(s);
        requireThat(
          s.plan === "team" &&
            Object.keys(s.members).length < ai.plans.team.seats,
          409,
          "Team plan with a free seat required.",
        );
        await charge(
          q,
          wid,
          "invitations",
          30,
          new Date().toISOString().slice(0, 10),
        );
        code = secret();
        await q(
          "insert into neural.invites(workspace,digest,email,role) values($1,$2,$3,$4) on conflict(workspace,email) do update set digest=excluded.digest,role=excluded.role,expires=now()+interval '48 hours'",
          [wid, hash(code), c.email.toLowerCase(), c.role],
        );
      } else if (c.action === "remove") {
        requireThat(s.members[c.user] && s.owner_id !== c.user);
        delete s.members[c.user];
        await q(
          "update neural.spaces set members=$2,revision=revision+1 where id=$1",
          [wid, s.members],
        );
      } else {
        if (c.action === "gateway") {
          const config = ai.config(wid, c.config);
          await q(
            "update neural.spaces set gateway=$2,connector_hash=null,revision=revision+1 where id=$1",
            [wid, config],
          );
        } else {
          requireThat(s.gateway.provider === "ollama");
          if (c.action === "pair") code = secret();
          await q(
            "update neural.spaces set connector_hash=$2,revision=revision+1 where id=$1",
            [wid, code ? hash(code) : null],
          );
        }
        await q("delete from neural.inference where workspace=$1", [wid]);
      }
      await audit(q, wid, u.id, c.action);
      return { id: wid, code };
    });
  }
}
