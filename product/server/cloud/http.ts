import { throttle } from "./rate.ts";
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { Engine } from "./engine.ts";
import { Accounts } from "./accounts.ts";
import {
  database,
  plans,
  requireThat,
  Problem,
  type User,
  type DB,
} from "./db.ts";
import { AI } from "./ai.ts";
import { configuredManaged } from "./managed.ts";
import { billing } from "./billing.ts";
type PublicConfig = { url: string; key: string };
export function supabase(pub: PublicConfig, db: DB) {
  const opts = {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: (url: Parameters<typeof fetch>[0], init?: RequestInit) =>
        fetch(url, {
          ...init,
          redirect: "error",
          signal: AbortSignal.timeout(10000),
        }),
    },
  };
  const auth = createClient(pub.url, pub.key, opts);

  return {
    async verify(token: string) {
      const { data, error } = await auth.auth.getUser(token);
      requireThat(
        !error &&
          data.user?.email &&
          data.user.email_confirmed_at &&
          !data.user.is_anonymous,
        401,
        "Sign in with a verified email.",
      );
      return {
        id: z.uuid().parse(data.user.id),
        email: data.user.email.toLowerCase(),
      };
    },
    async archive(
      wid: string,
      id: string,
      text: string,
      actor: string,
      token?: string,
    ) {
      requireThat(token, 401);
      const path = wid + "/" + id + ".txt";
      const storage = createClient(pub.url, pub.key, {
        ...opts,
        accessToken: async () => token,
      }).storage.from("neural-sources");
      await db.tx(actor, async (q) => {
        await q(
          "delete from neural.archive_permits where workspace=$1 and expires<=now()",
          [wid],
        );
        await q(
          "insert into neural.archive_permits(workspace,actor,path) values($1,$2,$3)",
          [wid, actor, path],
        );
      });
      try {
        const { error } = await storage.upload(path, Buffer.from(text), {
          contentType: "text/plain",
          upsert: false,
        });
        requireThat(!error, 503, "Private source archive unavailable.");
      } finally {
        await db.tx(actor, (q) =>
          q(
            "delete from neural.archive_permits where workspace=$1 and path=$2",
            [wid, path],
          ),
        );
      }
    },
  };
}
async function bytes(req: IncomingMessage) {
  let n = 0;
  const list: Buffer[] = [];
  for await (const chunk of req) {
    n += chunk.length;
    requireThat(n <= 1300000, 413, "Request too large.");
    list.push(chunk);
  }
  return Buffer.concat(list);
}
export function cloud(
  engine: Engine,
  pub: PublicConfig,
  origin: string,
  verify: (token: string) => Promise<User>,
  payment?: ReturnType<typeof billing>,
  trace: (line: string) => void = () => {},
  workerReady: () => boolean = () => true,
) {
  const { ai } = engine;
  const accounts = new Accounts(ai, payment?.checkout);
  const files = new Map([
    ["/", "text/html"],
    ["/app.js", "text/javascript"],
    ["/app.css", "text/css"],
    ["/neuralos.png", "image/png"],
    ["/pdf.worker.min.mjs", "text/javascript"],
  ]);
  const rates = new Map<string, { time: number; count: number }>();
  function localLimit(key: string, max: number) {
    const time = Math.floor(Date.now() / 60000);
    const item = rates.get(key);
    const count = item?.time === time ? item.count + 1 : 1;
    rates.set(key, { time, count });
    if (rates.size > 10000)
      for (const [k, v] of rates) if (v.time < time) rates.delete(k);
    requireThat(count <= max, 429, "Slow down and retry in one minute.");
  }
  return createServer(async (req, res) => {
    const id = randomUUID(),
      started = performance.now();
    res.setHeader("X-Request-Id", id);
    res.once("finish", () => {
      const route =
        [
          "/api/state",
          "/api/account",
          "/api/brain",
          "/api/commands",
          "/api/ops",
          "/connector",
          "/stripe/webhook",
          "/healthz",
          "/livez",
          "/readyz",
          "/v1/simulations",
          "/v1/brain",
        ].find((p) => p === req.url) ??
        (req.url?.startsWith("/v1/") ? "agent" : "other");
      trace(
        JSON.stringify({
          event: "http",
          id,
          route,
          status: res.statusCode,
          ms: Math.round(performance.now() - started),
        }),
      );
    });
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'self' " +
        new URL(pub.url).origin +
        " https://api.pwnedpasswords.com/range/" +
        "; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
    );
    const send = (value: unknown, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    const path = req.url || "";
    try {
      if (req.method === "GET" && path === "/livez") return send({ ok: true });
      if (req.method === "GET" && (path === "/healthz" || path === "/readyz")) {
        if (path === "/readyz" && !workerReady())
          return send({ ok: false }, 503);
        try {
          await ai.db.tx(null, (q) =>
            q(
              "select j.id,j.binding,c.nanos,m.period,r.hits from neural.rate_windows r,neural.jobs j,neural.managed_calls c,neural.managed_total m,neural.archive_permits p limit 0",
            ),
          );
          send(
            path === "/readyz"
              ? {
                  ok: true,
                  managed:
                    ai.managed?.provider ??
                    (ai.managed ? "configured" : "preview"),
                }
              : { ok: true },
          );
        } catch {
          send({ ok: false }, 503);
        }
        return;
      }
      if (req.method === "GET" && files.has(path)) {
        let content = readFileSync(
          new URL(
            "../../dist" + (path === "/" ? "/index.html" : path),
            import.meta.url,
          ),
        );
        if (path === "/")
          content = Buffer.from(
            content
              .toString()
              .replace(
                "<head>",
                '<head><meta name="neural-cloud" content="' +
                  Buffer.from(JSON.stringify(pub)).toString("base64") +
                  '">',
              ),
          );
        res.writeHead(200, {
          "Content-Type":
            path === "/neuralos.png"
              ? "image/png"
              : files.get(path) + "; charset=utf-8",
        });
        res.end(content);
        return;
      }
      requireThat(req.method === "GET" || req.method === "POST", 405);
      requireThat(!req.headers.origin || req.headers.origin === origin);
      if (req.method === "POST" && path === "/stripe/webhook") {
        requireThat(payment);
        try {
          await payment.webhook(
            await bytes(req),
            String(req.headers["stripe-signature"] || ""),
          );
        } catch {
          send({ error: "Webhook rejected" }, 400);
          return;
        }
        return send({ ok: true });
      }
      const token = req.headers.authorization?.match(
        /^Bearer ([^\s]{20,8192})$/,
      )?.[1];
      requireThat(token, 401, "Sign in required.");
      const read = async () => {
        if (req.method !== "POST") return;
        requireThat(
          req.headers["content-type"]?.split(";")[0] === "application/json",
          415,
        );
        return JSON.parse((await bytes(req)).toString("utf8"));
      };
      if (path === "/connector") {
        localLimit("connector:" + req.socket.remoteAddress, 1200);
        return send(await ai.connector(token, await read()));
      }
      const actor = await verify(token);
      await ai.db.tx(actor.id, (q) => throttle(q, "user", actor.id));
      const wid = String(req.headers["x-workspace"] ?? "");
      const raw = await read();
      if (path === "/api/account")
        return send(await accounts.handle(actor, wid, raw));
      return send(await engine.handle(actor, wid, path, raw, token));
    } catch (e) {
      if (e instanceof Problem) return send({ error: e.message }, e.status);
      if (e instanceof SyntaxError || e instanceof z.ZodError)
        return send({ error: "Invalid request." }, 422);
      trace(JSON.stringify({ event: "request_failure", id }));
      send({ error: "Service unavailable." }, 503);
    }
  });
}
if (import.meta.main) {
  const env = process.env;
  function value(key: string) {
    const v = env[key];
    if (!v) throw Error("Missing " + key);
    return v;
  }
  const url = z.url({ protocol: /^https$/ }).parse(value("SUPABASE_URL"));
  const key = value("SUPABASE_PUBLISHABLE_KEY");
  requireThat(
    key.startsWith("sb_publishable_"),
    500,
    "Use a publishable client key.",
  );
  const pub = { url, key };
  const origin = new URL(env.APP_ORIGIN || value("RENDER_EXTERNAL_URL"));
  requireThat(origin.protocol === "https:");
  const db = database(value("DATABASE_URL"), env.PG_CA);
  const limits = plans(env);
  const master = Buffer.from(value("KEY_ENCRYPTION_KEY"), "base64");
  const ai = new AI(
    db,
    limits,
    master,
    (env.OPENAI_MODELS ?? "gpt-5-mini-2025-08-07,gpt-4.1-mini").split(","),
    undefined,
    configuredManaged(env, master),
  );
  const { archive, verify } = supabase(pub, db);
  const engine = new Engine(ai, archive);
  const payments = billing(
    db,
    limits,
    origin.origin,
    env.STRIPE_TEST_KEY,
    env.STRIPE_TEST_WEBHOOK_SECRET,
  );
  let lastTick = Date.now();
  const server = cloud(
    engine,
    pub,
    origin.origin,
    verify,
    payments,
    (line) => console.log(line),
    () => !lastFailure && Date.now() - lastTick < 120000,
  );
  let busy = false;
  let lastFailure = "";
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await engine.tick();
      lastTick = Date.now();
      lastFailure = "";
    } catch {
      if (!lastFailure)
        console.error(JSON.stringify({ event: "worker_unavailable" }));
      lastFailure = "failed";
    } finally {
      busy = false;
    }
  }, 1800);
  server.listen(Number(env.PORT || 10000), "0.0.0.0");
  process.on("SIGTERM", () => {
    clearInterval(timer);
    server.close();
  });
}
