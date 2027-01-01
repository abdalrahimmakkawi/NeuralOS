import { throttle } from "./rate.ts";
import { boundedJSON } from "../response.ts";
import { createHash, randomBytes } from "node:crypto";
import { seal, decrypt } from "./keys.ts";
import { reserve, runManaged, type Managed, type Purpose } from "./managed.ts";
import { z } from "zod";
import {
  space,
  month,
  requireThat,
  charge,
  audit,
  entitled,
  Problem,
  type DB,
  type Plans,
  type Space,
  type Gateway,
} from "./db.ts";
import type { Generate } from "../compiler.ts";
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const secret = () => randomBytes(32).toString("base64url");

export class AI {
  db: DB;
  plans: Plans;
  master: Buffer;
  models: string[];
  mock?: Generate;
  managed?: Managed;
  constructor(
    db: DB,
    plans: Plans,
    master: Buffer,
    models: string[],
    mock?: Generate,
    managed?: Managed,
  ) {
    requireThat(
      master.length === 32,
      500,
      "A 32-byte encryption key is required.",
    );
    this.managed = managed;
    this.mock = mock;
    this.db = db;
    this.plans = plans;
    this.master = master;
    this.models = models;
  }
  config(id: string, raw: unknown): Gateway {
    if (
      z.strictObject({ provider: z.literal("managed") }).safeParse(raw).success
    )
      return { provider: "managed", model: "Auto" };
    const c = z
      .strictObject({
        provider: z.enum(["offline", "openai", "ollama", "mock"]),
        model: z.string().regex(/^[a-zA-Z0-9._:-]{1,80}$/),
        key: z.string().trim().min(12).max(512).optional(),
      })
      .parse(raw);
    if (c.provider === "mock") requireThat(this.mock);
    if (c.provider === "openai") {
      requireThat(
        this.models.includes(c.model) && c.key,
        422,
        "Choose an allowed model and supply your key.",
      );
      return {
        provider: c.provider,
        model: c.model,
        sealed: seal(this.master, id, c.key),
      };
    }
    return {
      provider: c.provider,
      model: c.provider === "offline" ? "Rules" : c.model,
    };
  }
  describe(s: Space) {
    if (s.gateway.provider === "managed")
      return this.managed
        ? this.managed.provider === "cloudflare-free"
          ? "NeuralOS Managed AI · Cloudflare Free"
          : this.managed.provider === "groq-free"
            ? "NeuralOS Managed AI · Groq Free"
            : "NeuralOS Managed AI"
        : "Managed AI preview · local rules";
    return s.gateway.provider === "offline"
      ? "Offline"
      : s.gateway.provider + " / " + s.gateway.model;
  }
  generate(
    initial: Space,
    actor: string | null,
    purpose: Purpose = "compile",
  ): Generate | undefined {
    const managed =
      initial.gateway.provider === "managed" ? this.managed : undefined;
    if (
      initial.gateway.provider === "offline" ||
      (initial.gateway.provider === "managed" && !managed)
    )
      return undefined;
    return async (prompt) => {
      requireThat(
        prompt.data.length + prompt.system.length <= 32000,
        413,
        "Prompt too long.",
      );
      if (managed?.provider) {
        requireThat(
          Buffer.byteLength(prompt.system) +
            Buffer.byteLength(prompt.data) +
            256 <=
            managed.routes[purpose].inputMax,
          413,
          "This request exceeds the managed model context limit. Shorten the source or select offline rules.",
        );
      }
      const { s, hold } = await this.db.tx(actor, async (q) => {
        const s = await space(q, initial.id, true);
        entitled(s);
        requireThat(
          s.revision === initial.revision &&
            JSON.stringify(s.gateway) === JSON.stringify(initial.gateway) &&
            s.connector_hash === initial.connector_hash,
          409,
          "Workspace changed. Retry.",
        );
        const period = month();
        await charge(q, s.id, "ai", this.plans[s.plan].ai, period);
        await charge(
          q,
          s.id,
          "ai-minute",
          10,
          new Date().toISOString().slice(0, 16),
        );
        await audit(
          q,
          s.id,
          actor ?? "worker",
          "AI attempt " + s.gateway.provider + " / " + s.gateway.model,
        );
        const hold = managed
          ? await reserve(
              q,
              s,
              this.plans[s.plan],
              managed,
              purpose,
              period,
              actor,
            )
          : undefined;
        return { s, hold };
      });
      if (managed && hold)
        return runManaged(this.db, managed, hold, prompt, actor ?? "worker");
      const g = s.gateway;
      try {
        if (g.provider === "mock" && this.mock) return await this.mock(prompt);
        if (g.provider === "ollama") return await this.local(s, prompt);
        requireThat(
          g.provider === "openai" && g.sealed && this.models.includes(g.model),
        );
        const r = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(35000),
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + decrypt(this.master, s.id, g.sealed),
          },
          body: JSON.stringify({
            model: g.model,
            max_completion_tokens: 3000,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: prompt.system },
              { role: "user", content: prompt.data },
            ],
          }),
        });
        requireThat(r.ok, 502);
        const response = (await boundedJSON(r)) as {
          choices: [{ message: { content: string } }];
        };
        return JSON.parse(response.choices[0].message.content);
      } catch {
        await this.db.tx(null, (q) =>
          audit(q, s.id, actor ?? "worker", "AI failure " + g.provider),
        );
        throw new Problem(502, "Inference failed. Check provider settings.");
      }
    };
  }
  async local(s: Space, prompt: Parameters<Generate>[0]) {
    requireThat(s.connector_hash);
    const [r] = await this.db.tx(null, async (q) => {
      const live = await space(q, s.id, true);
      requireThat(
        live.connector_hash === s.connector_hash &&
          live.revision === s.revision,
      );
      return q(
        "insert into neural.inference(workspace,token_hash,request) values($1,$2,$3) returning id",
        [s.id, s.connector_hash, { ...prompt, model: s.gateway.model }],
      );
    });
    const limit = Date.now() + 50000;
    try {
      while (Date.now() < limit) {
        await new Promise((resolve) => setTimeout(resolve, 750));
        const [row] = await this.db.tx(null, (q) =>
          q(
            "select answer from neural.inference where workspace=$1 and id=$2 and expires>now()",
            [s.id, r.id],
          ),
        );
        if (!row) break;
        if (row.answer) return row.answer;
      }
      throw Error("Timeout");
    } finally {
      await this.db.tx(null, (q) =>
        q("delete from neural.inference where workspace=$1 and id=$2", [
          s.id,
          r.id,
        ]),
      );
    }
  }
  connector(token: string, raw: unknown) {
    const c = z
      .discriminatedUnion("action", [
        z.strictObject({ action: z.literal("poll") }),
        z.strictObject({
          action: z.literal("complete"),
          id: z.uuid(),
          answer: z.record(z.string(), z.unknown()),
        }),
      ])
      .parse(raw);
    return this.db.tx(null, async (q) => {
      const h = hash(token);
      const [s] = await q(
        "select id from neural.spaces where connector_hash=$1 and gateway->>'provider'='ollama'",
        [h],
      );
      requireThat(s);
      await throttle(q, "connector", s.id);
      if (c.action === "poll") {
        const [row] = await q(
          "update neural.inference set claimed=true where id=(select id from neural.inference where workspace=$1 and token_hash=$2 and not claimed and expires>now() order by expires limit 1 for update skip locked) returning id,request",
          [s.id, h],
        );
        return row ?? null;
      }
      const rows = await q(
        "update neural.inference set answer=$4 where id=$1 and workspace=$2 and token_hash=$3 and claimed and answer is null and expires>now() returning id",
        [c.id, s.id, h, c.answer],
      );
      requireThat(rows.length, 409, "Expired or unknown request.");
      return { ok: true };
    });
  }
}
