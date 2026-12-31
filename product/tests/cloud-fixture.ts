import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { randomUUID, randomBytes } from "node:crypto";
import { context, type DB, type Query, plans } from "../server/cloud/db.ts";
import { AI } from "../server/cloud/ai.ts";
import { cloud, supabase } from "../server/cloud/http.ts";
import { Engine } from "../server/cloud/engine.ts";
export async function listen(server: Server) {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return "http://127.0.0.1:" + (server.address() as { port: number }).port;
}
export async function postgres(location?: string) {
  const pg = new PGlite(location);
  const db: DB = {
    tx: (actor, fn) =>
      pg.transaction(async (tx) => {
        const q: Query = async (sql, args) => (await tx.query(sql, args)).rows;
        await context(q, actor);
        return fn(q);
      }),
  };
  return { pg, db };
}
export async function migrate(
  pg: PGlite,
  before?: (file: string) => Promise<void>,
) {
  await pg.exec(`create schema auth; create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create role authenticated;grant usage on schema auth to authenticated;
 create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(bucket_id text,name text); alter table storage.objects enable row level security;
 grant usage on schema storage to authenticated;grant select on storage.objects to authenticated;`);
  for (const file of readdirSync("supabase/migrations").sort()) {
    await before?.(file);
    await pg.exec(readFileSync("supabase/migrations/" + file, "utf8"));
  }
}
export async function fixture(location?: string) {
  const { pg, db } = await postgres(location);
  await migrate(pg);
  const users = new Map<
      string,
      { id: string; email: string; password: string }
    >(),
    tokens = new Map<string, object>();
  const archived: string[] = [];
  const fake = createServer(async (req, res) => {
    const path = req.url!.split("?")[0];
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c);
    const send = (v: unknown, status = 200) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "*",
        "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
      });
      res.end(JSON.stringify(v));
    };
    if (req.method === "OPTIONS") return send({});
    if (path.startsWith("/storage/v1/object/neural-sources/")) {
      if (!tokens.has(req.headers.authorization?.slice(7) ?? ""))
        return send({ message: "unauthorized" }, 403);
      archived.push(path);
      return send({ Key: path });
    }
    const token = req.headers.authorization?.slice(7) ?? "";
    if (path === "/auth/v1/user")
      return tokens.has(token)
        ? send(tokens.get(token))
        : send({ message: "Invalid" }, 401);
    if (path === "/auth/v1/logout") {
      tokens.delete(token);
      return send({});
    }
    const { email, password } = JSON.parse(
      Buffer.concat(chunks).toString() || "{}",
    );
    if (path === "/auth/v1/signup" && !users.has(email)) {
      const id = randomUUID();
      users.set(email, { id, password, email });
      await pg.query("insert into auth.users values($1)", [id]);
    }
    const match = users.get(email);
    if (!match || match.password !== password)
      return send({ message: "Invalid" }, 401);
    const user = {
      id: match.id,
      email,
      email_confirmed_at: new Date().toISOString(),
      app_metadata: {},
      user_metadata: {},
      aud: "authenticated",
      created_at: new Date().toISOString(),
    };
    const access_token = randomBytes(32).toString("hex");
    tokens.set(access_token, user);
    send({
      user,
      access_token,
      token_type: "bearer",
      refresh_token: randomUUID(),
      expires_in: 3600,
    });
  });
  const url = await listen(fake),
    pub = { url, key: "sb_publishable_fixture" };
  const platform = supabase(pub, db);
  const ai = new AI(
    db,
    plans({ TEAM_AI: "2", TEAM_SEATS: "3", TEAM_RUNS: "8" }),
    randomBytes(32),
    ["mock-cloud"],
    async () => ({ sources: [1] }),
  );
  const engine = new Engine(ai, platform.archive);
  const traces: string[] = [];
  const server = cloud(
    engine,
    pub,
    "http://localhost",
    platform.verify,
    undefined,
    (line) => traces.push(line),
  );
  // Map the ephemeral loopback browser port to the fixture's configured origin.
  server.prependListener("request", (req) => {
    if (req.headers.origin === "http://" + req.headers.host)
      req.headers.origin = "http://localhost";
  });
  const base = await listen(server);
  return {
    db,
    pg,
    engine,
    ai,
    base,
    url,
    archived,
    traces,
    server,
    fake,
    async close() {
      engine.search.close();
      server.close();
      fake.close();
      await pg.close();
    },
  };
}
