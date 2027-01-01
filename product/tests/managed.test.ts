import {
  cloudflareRoutes,
  cloudflareScope,
} from "../server/cloud/cloudflare.ts";
import { groqRoutes, groqScope } from "../server/cloud/groq.ts";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { fixture, migrate, postgres } from "./cloud-fixture.ts";
import { Accounts } from "../server/cloud/accounts.ts";
import { plans, space, Problem } from "../server/cloud/db.ts";
import {
  configuredManaged,
  credentialScope,
  routes,
  type Managed,
} from "../server/cloud/managed.ts";
import { seal, decrypt } from "../server/cloud/keys.ts";
import { canonical, templates } from "../server/core.ts";

test("upgrade only changes untouched offline defaults", async (t) => {
  const { pg } = await postgres();
  t.after(() => pg.close());
  const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await migrate(pg, async (file) => {
    if (!file.endsWith("_managed_ai.sql")) return;
    for (const [i, id] of ids.entries()) {
      await pg.query("insert into auth.users values($1)", [id]);
      await pg.query(
        "insert into neural.spaces(id,name,plan,owner_id,members) values($1,'Test','individual',$1,$2)",
        [id, { [id]: { role: "owner" } }],
      );
      if (i === 1)
        await pg.query(
          "insert into neural.audit(workspace,actor,event) values($1,'owner','gateway')",
          [id],
        );
      if (i > 1)
        await pg.query("update neural.spaces set gateway=$2 where id=$1", [
          id,
          { provider: i === 2 ? "openai" : "ollama", model: "test" },
        ]);
    }
  });
  for (const [i, id] of ids.entries()) {
    const [s] = (
      await pg.query<{ gateway: { provider: string } }>(
        "select gateway from neural.spaces where id=$1",
        [id],
      )
    ).rows;
    assert.equal(
      s.gateway.provider,
      ["managed", "offline", "openai", "ollama"][i],
    );
  }
});

const prompt = { system: "Return JSON.", data: "Synthetic evidence." };
const compile = { action: "compile", document: "demo-0" };
const fake: Managed["infer"] = async (_, r) => ({
  model: r.model,
  input: 100,
  cached: 20,
  output: 10,
  content: '{"sources":[1]}',
});
async function setup(t: TestContext) {
  const f = await fixture();
  t.after(() => f.close());
  assert.equal((await fetch(f.base + "/healthz")).status, 200);
  const accounts = new Accounts(f.ai);
  f.ai.plans = plans({});
  async function create(plan: "individual" | "team") {
    const user = { id: randomUUID(), email: randomUUID() + "@example.test" };
    await f.pg.query("insert into auth.users values($1)", [user.id]);
    const { id } = (await accounts.handle(user, "", {
      action: "create",
      name: plan,
      plan,
    })) as { id: string };
    const get = () => f.db.tx(user.id, (q) => space(q, id));
    const call = async () => f.ai.generate(await get(), user.id)!(prompt);
    const read = async () => (await accounts.handle(user, id)) as any;
    return { user, id, get, call, read };
  }
  return { ...f, accounts, create };
}

test("operator approval, scoped encryption, pinned managed transport and exact usage", async () => {
  const master = randomBytes(32),
    key = "sk-" + randomBytes(20).toString("hex");
  const encrypted = seal(master, credentialScope, key);
  assert.ok(!encrypted.includes(key));
  assert.throws(() => decrypt(master, randomUUID(), encrypted));
  const env = { MANAGED_SEALED_KEY: encrypted, MANAGED_MONTHLY_CENTS: "100" };
  assert.equal(configuredManaged(env, master), undefined);
  assert.equal(
    configuredManaged({ ...env, MANAGED_MODE: "preview" }, master),
    undefined,
  );
  const active = { ...env, MANAGED_MODE: "approved" };
  assert.throws(() =>
    configuredManaged({ ...active, MANAGED_MONTHLY_CENTS: "0" }, master),
  );
  assert.throws(() =>
    configuredManaged({ ...active, MANAGED_SEALED_KEY: "" }, master),
  );
  assert.throws(() => configuredManaged(active, randomBytes(32)));
  let sent = 0;
  const managed = configuredManaged(active, master, async (url, opts) => {
    assert.equal(url, "https://api.openai.com/v1/chat/completions");
    assert.equal(
      new Headers(opts?.headers).get("Authorization"),
      "Bearer " + key,
    );
    assert.equal(opts?.redirect, "error");
    assert.ok(opts?.signal);
    const body = JSON.parse(String(opts?.body));
    assert.equal(body.model, routes.compile.model);
    assert.equal(body.max_completion_tokens, routes.compile.outputMax);
    assert.equal(body.store, false);
    sent++;
    return Response.json({
      model: body.model,
      choices: [{ message: { content: "{}" } }],
      usage: {
        prompt_tokens: 50,
        completion_tokens: 2,
        total_tokens: 52,
        prompt_tokens_details: { cached_tokens: 10 },
      },
    });
  })!;
  assert.deepEqual(
    await managed.infer(prompt, routes.compile, new AbortController().signal),
    {
      model: routes.compile.model,
      input: 50,
      output: 2,
      cached: 10,
      content: "{}",
    },
  );
  assert.equal(sent, 1);
});

test("both plans default to managed preview, mock routes compile skills and select agent evidence with isolated meters", async (t) => {
  const f = await setup(t),
    a = await f.create("individual"),
    b = await f.create("team");
  for (const w of [a, b]) {
    const data = await w.read();
    assert.equal(data.provider, "managed");
    assert.equal(data.managedActive, false);
    assert.equal(f.ai.generate(await w.get(), w.user.id), undefined);
    assert.equal(data.managed.tokens, 0);
  }
  assert.throws(() =>
    f.ai.config(a.id, { provider: "managed", model: "rogue" }),
  );
  assert.throws(() =>
    f.ai.config(a.id, { provider: "managed", key: "user supplied key" }),
  );
  const called: string[] = [];
  const { source, testCases, ...skill } = canonical(
    { ...templates[0], id: "demo-0", version: 1, approved: true },
    1,
  );
  f.ai.managed = {
    routes,
    monthlyCents: 500,
    infer: async (p, r, signal) => {
      called.push(r.model);
      const usage = await fake(p, r, signal);
      if (r.model === routes.compile.model)
        return { ...usage, content: JSON.stringify(skill) };
      assert.ok(p.data.includes("Payroll goes to Finance"));
      return usage;
    },
  };
  await f.engine.handle(a.user, a.id, "/api/commands", compile);
  assert.equal((await a.get()).state.workspace.revisions[0].status, "Draft");
  const brain = (body: unknown) =>
    f.engine.handle(b.user, b.id, "/api/brain", body) as Promise<{
      result: string;
    }>;
  // This engine-only test has no HTTP session. The cloud API suite covers the storage adapter.
  f.engine.archive = async () => {};
  const { result: id } = await brain({
    action: "import",
    file: { owner: "HR", title: "Policy", text: "Payroll goes to Finance." },
  });
  await brain({ action: "approve", id });
  const job = await brain({
    action: "submit",
    key: randomUUID(),
    kind: "Research brief",
    team: "Auto",
    request: "Payroll process",
    useModel: true,
  });
  await brain({ action: "release", id: job.result });
  assert.equal(await f.engine.tick(), true);
  assert.equal(JSON.parse((await b.get()).state.jobs[0].body).status, "Review");
  assert.deepEqual(called, [routes.compile.model, routes.evidence.model]);
  const aa = await a.read(),
    bb = await b.read();
  assert.deepEqual(aa.managed, {
    tokens: 110,
    input: 100,
    output: 10,
    cached: 20,
    nanos: 40500,
    reserved: 0,
    reservedNanos: 0,
    uncertain: 0,
  });
  assert.equal(bb.managed.nanos, 8100);
  assert.equal(aa.usage.ai, 1);
  assert.equal(bb.usage.ai, 1);
  assert.equal(
    Number(
      (await f.pg.query<any>("select nanos from neural.managed_total")).rows[0]
        .nanos,
    ),
    48600,
  );
  assert.equal(
    (
      await f.db.tx(a.user.id, (q) =>
        q("select * from neural.managed_calls where workspace=$1", [b.id]),
      )
    ).length,
    0,
  );
  assert.equal(
    (await f.db.tx(a.user.id, (q) => q("select * from neural.managed_total")))
      .length,
    0,
  );
  assert.ok(
    !JSON.stringify(
      (await f.pg.query("select * from neural.managed_calls")).rows,
    ).includes("Payroll"),
  );
});

test("concurrent calls cannot spend the same tokens or exceed workspace and platform caps", async (t) => {
  const f = await setup(t),
    a = await f.create("individual"),
    b = await f.create("team");
  function gate() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }
  const started = gate(),
    finish = gate();
  let called = 0;
  f.ai.managed = {
    routes,
    monthlyCents: 11,
    infer: async (...args) => {
      called++;
      started.resolve();
      await finish.promise;
      return fake(...args);
    },
  };
  f.ai.plans.individual.tokens = 403000;
  const first = a.call();
  await Promise.race([started.promise, first]);
  try {
    const current = await a.read();
    assert.equal(current.managed.reserved, 403000);
    assert.equal(current.managed.reservedNanos, 106000000);
    await assert.rejects(a.call(), /token budget/);
    f.ai.plans.individual.tokens = 1000000;
    f.ai.plans.individual.managedCents = 11;
    await assert.rejects(a.call(), /spending limit/);
    await assert.rejects(b.call(), /capacity exhausted/);
    assert.equal((await b.read()).usage.ai, undefined);
    assert.equal((await a.read()).usage.ai, 1);
    assert.equal(called, 1);
  } finally {
    finish.resolve();
  }
  await first;
  assert.equal((await a.read()).managed.reserved, 0);
  await b.call();
  assert.equal(called, 2);
  f.ai.plans.team.tokens = 0;
  await assert.rejects(
    f.engine.handle(b.user, b.id, "/api/commands", compile),
    (e) => e instanceof Problem && e.status === 429,
  );
  assert.equal(called, 2);
});

test("timeouts and malformed meters keep holds, invalid JSON settles and future NeuralOS routes share enforcement", async (t) => {
  const f = await setup(t),
    a = await f.create("individual");
  const tuned = { ...routes.compile, model: "ft:neuralos-compiler-v1" };
  const managed: Managed = {
    routes: { ...routes, compile: tuned },
    monthlyCents: 500,
    infer: async () => {
      throw Error("timeout");
    },
  };
  f.ai.managed = managed;
  await assert.rejects(a.call(), /Managed AI request failed/);
  managed.infer = async (...args) => ({ ...(await fake(...args)), output: -1 });
  await assert.rejects(a.call(), /Managed AI request failed/);
  managed.infer = async (...args) => ({
    ...(await fake(...args)),
    model: "unexpected-model",
  });
  await assert.rejects(a.call(), /Managed AI request failed/);
  managed.infer = async (...args) => ({
    ...(await fake(...args)),
    content: "broken",
  });
  await assert.rejects(a.call(), /Managed AI request failed/);
  const meter = (await a.read()).managed;
  assert.equal(meter.uncertain, 3);
  assert.equal(meter.nanos, 318040500);
  assert.equal(meter.reserved, 1209000);
  managed.infer = fake;
  assert.deepEqual(await a.call(), { sources: [1] });
  assert.ok(
    (
      await f.pg.query<any>("select model from neural.managed_calls")
    ).rows.every((r) => r.model === tuned.model),
  );
  f.ai.plans.individual.managedCents = 32;
  await assert.rejects(a.call(), /spending limit/);
});

test("Groq Free requires a zero budget, isolates credentials and rejects forged routes", async () => {
  const master = randomBytes(32),
    credential = "gsk_" + randomBytes(28).toString("hex");
  const env = { MANAGED_MODE: "groq-free", MANAGED_MONTHLY_CENTS: "0" };
  assert.equal(configuredManaged(env, master), undefined);
  assert.throws(() =>
    configuredManaged(
      { ...env, MANAGED_MONTHLY_CENTS: "1", GROQ_FREE_API_KEY: credential },
      master,
    ),
  );
  assert.throws(() =>
    configuredManaged(
      { ...env, MANAGED_SEALED_KEY: seal(master, credentialScope, credential) },
      master,
    ),
  );
  const active = { ...env, GROQ_FREE_API_KEY: credential };
  let calls = 0;
  const g = configuredManaged(active, master, async (url, opts) => {
    calls++;
    assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(opts?.redirect, "error");
    assert.ok(opts?.signal);
    assert.equal(
      new Headers(opts?.headers).get("Authorization"),
      "Bearer " + credential,
    );
    const body = JSON.parse(String(opts?.body));
    assert.equal(body.include_reasoning, false);
    assert.equal(body.response_format.type, "json_object");
    return Response.json({
      model: body.model,
      choices: [
        {
          finish_reason: calls === 1 ? "length" : "stop",
          message: { content: "{}" },
        },
      ],
      usage: { prompt_tokens: 9, completion_tokens: 3, total_tokens: 12 },
    });
  })!;
  assert(!active.GROQ_FREE_API_KEY);
  assert(!JSON.stringify(g).includes(credential));
  const signal = AbortSignal.timeout(5000);
  await assert.rejects(g.infer(prompt, routes.compile, signal));
  assert.equal(calls, 0);
  await assert.rejects(g.infer(prompt, groqRoutes.compile, signal));
  assert.equal(
    (await g.infer(prompt, groqRoutes.evidence, signal)).model,
    "openai/gpt-oss-20b",
  );
});

test("Groq Free uses two hosted models, shared rolling limits, isolated usage and no paid fallback", async (t) => {
  const f = await setup(t),
    a = await f.create("individual"),
    b = await f.create("team");
  const master = randomBytes(32),
    credential = "gsk_" + randomBytes(24).toString("hex");
  const { source, testCases, ...draft } = canonical(
    { ...templates[0], id: "demo-0", approved: true, version: 1 },
    1,
  );
  const calls: string[] = [];
  f.ai.managed = configuredManaged(
    {
      MANAGED_MODE: "groq-free",
      MANAGED_MONTHLY_CENTS: "0",
      MANAGED_SEALED_KEY: seal(master, groqScope, credential),
    },
    master,
    async (url, opts) => {
      const body = JSON.parse(String(opts?.body));
      calls.push(body.model);
      if (calls.length === 3) return new Response(null, { status: 429 });
      return Response.json({
        model: body.model,
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify(
                calls.length === 1 ? draft : { sources: [1] },
              ),
            },
          },
        ],
        usage: {
          prompt_tokens: 1250,
          completion_tokens: 80,
          total_tokens: 1330,
        },
      });
    },
  );
  const r = await fetch(f.base + "/readyz");
  assert.equal(((await r.json()) as any).managed, "groq-free");
  await f.engine.handle(a.user, a.id, "/api/commands", compile);
  assert.equal((await a.get()).state.workspace.revisions[0].status, "Draft");
  await assert.rejects(b.call(), /capacity/);
  assert.equal((await b.read()).managed.tokens, 0);
  const evidence = f.ai.generate(await b.get(), b.user.id, "evidence")!;
  await assert.rejects(
    evidence({ ...prompt, data: "x".repeat(7000) }),
    /context limit/,
  );
  assert.deepEqual(await evidence(prompt), { sources: [1] });
  assert.deepEqual(calls, ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]);
  for (const w of [a, b]) {
    const data = await w.read();
    assert.equal(data.managedProvider, "groq-free");
    assert.equal(data.managed.tokens, 1330);
    assert.equal(data.managed.nanos, 0);
    assert(!JSON.stringify(data).includes(credential));
  }
  await f.pg.exec(
    "update neural.managed_calls set created=now()-interval '2 minutes'",
  );
  await assert.rejects(b.call(), /rate limit/);
  assert.equal((await b.read()).managed.uncertain, 1);
  await assert.rejects(b.call(), /capacity/);
  assert.equal(calls.length, 3);
  assert.equal(
    (await f.pg.query("select * from neural.managed_total")).rows.length,
    0,
  );
});
test("Workers AI restricts credentials, host, model, spend and completion metadata", async () => {
  const master = randomBytes(32),
    account = randomBytes(16).toString("hex"),
    token = randomBytes(32).toString("base64url");
  const base = {
    MANAGED_MODE: "cloudflare-free",
    MANAGED_MONTHLY_CENTS: "0",
    CLOUDFLARE_ACCOUNT_ID: account,
  };
  assert.equal(configuredManaged(base, master), undefined);
  const env = { ...base, CLOUDFLARE_API_TOKEN: token };
  assert.throws(() =>
    configuredManaged({ ...env, MANAGED_MONTHLY_CENTS: "1" }, master),
  );
  assert.throws(() =>
    configuredManaged({ ...env, CLOUDFLARE_ACCOUNT_ID: "../wrong" }, master),
  );
  const sealed = seal(master, cloudflareScope(account), token);
  assert.throws(() =>
    configuredManaged(
      {
        ...base,
        MANAGED_SEALED_KEY: sealed,
        CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
      },
      master,
    ),
  );
  let calls = 0;
  const cf = configuredManaged(env, master, async (url, opts) => {
    assert.equal(
      url,
      "https://api.cloudflare.com/client/v4/accounts/" +
        account +
        "/ai/v1/chat/completions",
    );
    assert.equal(opts?.redirect, "error");
    assert.equal(
      new Headers(opts?.headers).get("Authorization"),
      "Bearer " + token,
    );
    const body = JSON.parse(String(opts?.body));
    assert.equal(body.model, "@cf/openai/gpt-oss-120b");
    assert.equal(body.max_tokens, 4096);
    assert.ok(opts?.signal);
    calls++;
    return Response.json({
      model: calls === 1 ? "wrong" : body.model,
      choices: [{ finish_reason: "stop", message: { content: "{}" } }],
      usage: {
        prompt_tokens: 100,
        completion_tokens: 20,
        total_tokens: calls === 2 ? 121 : 120,
      },
    });
  })!;
  assert(!env.CLOUDFLARE_API_TOKEN);
  assert(!JSON.stringify(cf).includes(token));
  const signal = AbortSignal.timeout(4000);
  await assert.rejects(cf.infer(prompt, groqRoutes.compile, signal));
  assert.equal(calls, 0);
  await assert.rejects(cf.infer(prompt, cf.routes.compile, signal));
  await assert.rejects(cf.infer(prompt, cf.routes.compile, signal));
  assert.equal((await cf.infer(prompt, cf.routes.compile, signal)).input, 100);
});

test("Workers AI shares a single rolling allowance across models and workspaces and retains uncertain holds", async (t) => {
  const f = await setup(t),
    a = await f.create("individual"),
    b = await f.create("team");
  const master = randomBytes(32),
    account = randomBytes(16).toString("hex");
  const { source, testCases, ...draft } = canonical(
    { ...templates[0], id: "demo-0", approved: true, version: 1 },
    1,
  );
  const calls: string[] = [];
  f.ai.managed = configuredManaged(
    {
      MANAGED_MODE: "cloudflare-free",
      MANAGED_MONTHLY_CENTS: "0",
      CLOUDFLARE_ACCOUNT_ID: account,
      MANAGED_SEALED_KEY: seal(
        master,
        cloudflareScope(account),
        randomBytes(32).toString("hex"),
      ),
    },
    master,
    async (_, opts) => {
      const body = JSON.parse(String(opts?.body));
      calls.push(body.model);
      if (calls.length === 3) return new Response(null, { status: 429 });
      return Response.json({
        model: body.model,
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify(
                calls.length === 1 ? draft : { sources: [1] },
              ),
            },
          },
        ],
        usage: {
          prompt_tokens: 1000,
          completion_tokens: 100,
          total_tokens: 1100,
        },
      });
    },
  );
  assert.equal(
    ((await (await fetch(f.base + "/readyz")).json()) as any).managed,
    "cloudflare-free",
  );
  await f.engine.handle(a.user, a.id, "/api/commands", compile);
  assert.equal((await a.get()).state.workspace.revisions[0].status, "Draft");
  const evidence = f.ai.generate(await b.get(), b.user.id, "evidence")!;
  await assert.rejects(
    evidence({ ...prompt, data: "x".repeat(12000) }),
    /context limit/,
  );
  assert.deepEqual(await evidence(prompt), { sources: [1] });
  assert.deepEqual(calls, [
    "@cf/openai/gpt-oss-120b",
    "@cf/openai/gpt-oss-20b",
  ]);
  for (const w of [a, b]) {
    const data = await w.read();
    assert.equal(data.managedProvider, "cloudflare-free");
    assert.equal(data.managed.tokens, 1100);
    assert.equal(data.managed.nanos, 0);
  }
  await assert.rejects(a.call(), /rate limit/);
  assert.equal((await a.read()).managed.uncertain, 1);
  // 13 additional 120B holds plus the uncertain call leave insufficient room for 20B.
  await f.pg.query(
    "insert into neural.managed_calls(workspace,period,purpose,model,tokens,nanos) select $1,'2026-12','compile',$2,16096,0 from generate_series(1,13)",
    [a.id, cloudflareRoutes.compile.model],
  );
  await assert.rejects(evidence(prompt), /capacity/);
  assert.equal(calls.length, 3);
  await f.pg.exec(
    "update neural.managed_calls set created=now()-interval '25 hours'",
  );
  assert.deepEqual(await evidence(prompt), { sources: [1] });
});
test("member quota reserves, settles and rejects an over-limit user without reducing a teammate's budget", async (t) => {
  const f = await setup(t),
    a = await f.create("team"),
    b = await f.create("individual");
  const code = (
    (await f.accounts.handle(a.user, a.id, {
      action: "invite",
      role: "member",
      email: b.user.email,
    })) as { code: string }
  ).code;
  await f.accounts.handle(b.user, "", { action: "accept", code });
  f.ai.plans.team.memberTokens =
    groqRoutes.compile.inputMax + groqRoutes.compile.outputMax;
  f.ai.managed = {
    provider: "groq-free",
    monthlyCents: 0,
    routes: groqRoutes,
    infer: fake,
  };
  await a.call();
  assert.equal((await a.read()).memberTokens, 110);
  await assert.rejects(a.call(), /Member token budget/);
  assert.equal((await a.read()).usage.ai, 1);
  const second = () => f.accounts.handle(b.user, a.id) as Promise<any>;
  assert.equal((await second()).memberTokens, 0);
  assert(!JSON.stringify((await second()).usage).includes(a.user.id));
  await f.ai.generate(await a.get(), b.user.id, "evidence")!(prompt);
  assert.equal((await second()).memberTokens, 110);
  assert.equal((await a.read()).managed.tokens, 220);
  await f.accounts.handle(a.user, a.id, { action: "remove", user: b.user.id });
  await assert.rejects(
    f.ai.generate(await a.get(), b.user.id, "evidence")!(prompt),
  );
});
