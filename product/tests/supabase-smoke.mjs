// Destructive only to its own disposable local CI stack. Never targets a remote project.
import { createClient } from "@supabase/supabase-js";
import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { strict as assert } from "node:assert";
import { AI } from "../server/cloud/ai.ts";
import { Engine } from "../server/cloud/engine.ts";
import { context, plans } from "../server/cloud/db.ts";
import { cloud, supabase } from "../server/cloud/http.ts";
import { once } from "node:events";

const local = ["127.0.0.1", "localhost"];
const url = process.env.API_URL,
  connectionString = process.env.DB_URL;
assert.ok(
  local.includes(new URL(url).hostname) &&
    local.includes(new URL(connectionString).hostname),
);
const key = process.env.PUBLISHABLE_KEY || process.env.ANON_KEY;

const bootstrap = new Pool({ connectionString });
const login = new URL(connectionString);
login.username = "neural_login";
login.password = randomBytes(32).toString("hex");
try {
  await bootstrap.query(
    `create role neural_login login noinherit nosuperuser nocreatedb nocreaterole nobypassrls password '${login.password}'`,
  );
  await bootstrap.query("grant neural_runtime to neural_login");
} finally {
  await bootstrap.end();
}
const pool = new Pool({ connectionString: login.toString() });
const db = {
  async tx(actor, fn) {
    const client = await pool.connect();
    try {
      await client.query("begin");
      const q = async (sql, args) => (await client.query(sql, args)).rows;
      await context(q, actor);
      const result = await fn(q);
      await client.query("commit");
      return result;
    } catch (e) {
      await client.query("rollback");
      throw e;
    } finally {
      client.release();
    }
  },
};
const pub = { url, key };
const adapter = supabase(pub, db);
const ai = new AI(db, plans({}), randomBytes(32), [], async () => ({
  sources: [1],
}));
const server = cloud(
  new Engine(ai, adapter.archive),
  pub,
  "http://localhost",
  adapter.verify,
);
server.listen(0, "127.0.0.1");
await once(server, "listening");
try {
  const base = "http://127.0.0.1:" + server.address().port;
  async function login() {
    const sdk = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const input = {
      email: randomUUID() + "@example.com",
      password: randomBytes(24).toString("base64url"),
    };
    assert.equal((await sdk.auth.signUp(input)).error, null);
    const { data, error } = await sdk.auth.signInWithPassword(input);
    assert.equal(error, null);
    return {
      sdk,
      call: (id, path, body) =>
        fetch(base + path, {
          method: body ? "POST" : "GET",
          headers: {
            Authorization: "Bearer " + data.session.access_token,
            "X-Workspace": id,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        }),
    };
  }
  const a = await login(),
    b = await login();
  const { id } = await (
    await a.call("", "/api/account", {
      action: "create",
      name: "Local smoke",
      plan: "team",
    })
  ).json();
  assert.ok(id);
  const { result } = await (
    await a.call(id, "/api/brain", {
      action: "import",
      file: { title: "Smoke", owner: "Tester", text: "Synthetic test only." },
    })
  ).json();
  assert.ok(result);
  assert.ok(
    (
      await a.sdk.storage
        .from("neural-sources")
        .upload(id + "/unauthorized.txt", Buffer.from("blocked"), {
          contentType: "text/plain",
        })
    ).error,
  );
  assert.equal((await b.call(id, "/api/state")).status, 403);
  const path = id + "/" + result + ".txt";
  assert.equal(
    (await a.sdk.storage.from("neural-sources").download(path)).error,
    null,
  );
  assert.ok((await b.sdk.storage.from("neural-sources").download(path)).error);
  console.log("Real local Supabase Auth, Postgres and Storage smoke passed.");
} finally {
  server.close();
  await pool.end();
}
