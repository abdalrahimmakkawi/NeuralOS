import { throttle } from "../server/cloud/rate.ts";
import { procedure } from "./procedure.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixture, postgres } from "./cloud-fixture.ts";
import { billing } from "../server/cloud/billing.ts";
import { space } from "../server/cloud/db.ts";
test("SaaS HTTP lifecycle, actual PostgreSQL policies, quotas, worker recovery and isolation", async (t) => {
  const location = mkdtempSync(join(tmpdir(), "neural-pg-"));
  const f = await fixture(location);
  let closed = false;
  t.after(async () => {
    if (!closed) await f.close();
  });
  async function login(email: string) {
    const payload = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password: randomBytes(20).toString("hex"),
      }),
    };
    assert.equal((await fetch(f.url + "/auth/v1/signup", payload)).status, 200);
    const resp = await fetch(
      f.url + "/auth/v1/token?grant_type=password",
      payload,
    );
    assert.equal(resp.status, 200);
    const { user, access_token } = (await resp.json()) as any;
    const call = async (
      wid: string,
      body?: unknown,
      path = "/api/account",
      status = 200,
    ) => {
      const r = await fetch(f.base + path, {
        method: body ? "POST" : "GET",
        headers: {
          "x-workspace": wid,
          Authorization: "Bearer " + access_token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      const result = (await r.json()) as any;
      assert.equal(
        r.status,
        status,
        JSON.stringify([path, (body as any)?.action, result]).slice(0, 400),
      );
      return result;
    };
    return { call, id: user.id, email };
  }
  for (const p of ["/livez", "/readyz", "/healthz"]) {
    const result = await fetch(f.base + p);
    assert.equal(result.status, 200);
    assert.match(result.headers.get("X-Request-Id")!, /^[a-f0-9-]{36}$/);
  }
  await fetch(f.base + "/v1/tasks/SECRET?raw=SECRET", {
    headers: { Authorization: "Bearer SECRET" },
  });
  assert(f.traces.length >= 4);
  assert(!f.traces.join("").includes("SECRET"));
  // Independent accounts have separate persistent counters.
  const a = await login("owner@example.test"),
    b = await login("member@example.test"),
    c = await login("outsider@example.test"),
    admin = await login("admin@example.test");
  assert.equal((await fetch(f.base + "/api/state")).status, 401);
  await f.pg.query(
    "insert into neural.rate_windows values('user',$1,now()+interval '1 minute',149)",
    [c.id],
  );
  const concurrent = await Promise.allSettled(
    [1, 2].map(() => f.db.tx(c.id, (q) => throttle(q, "user", c.id))),
  );
  assert.equal(concurrent.filter((x) => x.status === "fulfilled").length, 1);
  await c.call("", undefined, "/api/account", 429);
  assert.deepEqual(
    await f.db.tx(a.id, (q) =>
      q("select * from neural.rate_windows where subject=$1", [c.id]),
    ),
    [],
  );
  await f.pg.query(
    "update neural.rate_windows set bucket=now()-interval '2 minutes' where subject=$1",
    [c.id],
  );
  const { id } = await a.call("", {
    action: "create",
    name: "Alpha",
    plan: "team",
  });
  const other = (
    await c.call("", { action: "create", name: "Beta", plan: "individual" })
  ).id;
  await c.call(
    other,
    { action: "invite", email: a.email, role: "member" },
    undefined,
    409,
  );
  const invite = async (email: string, role = "member") =>
    (await a.call(id, { action: "invite", email, role })).code;
  const code = await invite(b.email);
  await c.call("", { action: "accept", code }, undefined, 403);
  await b.call("", { action: "accept", code });
  await b.call("", { action: "accept", code }, undefined, 403);
  await admin.call("", {
    action: "accept",
    code: await invite(admin.email, "admin"),
  });
  await inviteFull();
  async function inviteFull() {
    await a.call(
      id,
      { action: "invite", email: c.email, role: "member" },
      undefined,
      409,
    );
  }
  for (const path of ["/api/account", "/api/state", "/api/brain", "/v1/schema"])
    await c.call(id, undefined, path, 403);
  await c.call(
    id,
    { action: "compile", document: "demo-0" },
    "/api/commands",
    403,
  );
  assert.equal(
    (
      await f.db.tx(c.id, (q) =>
        q("select id from neural.spaces where id=$1", [id]),
      )
    ).length,
    0,
  );
  assert.equal(
    (
      await f.db.tx(c.id, (q) =>
        q("update neural.spaces set name='Oops' where id=$1 returning id", [
          id,
        ]),
      )
    ).length,
    0,
  );
  await f.pg.query("insert into storage.objects values('neural-sources',$1)", [
    id + "/text.txt",
  ]);
  for (const user of [c, a]) {
    await f.pg.transaction(async (tx) => {
      await tx.query("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        user.id,
      ]);
      assert.equal(
        (await tx.query("select * from storage.objects")).rows.length,
        user === a ? 1 : 0,
      );
    });
  }
  const api = "/api/commands",
    brain = "/api/brain";
  await admin.call(id, { action: "compile", document: "demo-0" }, api);
  const review = {
    action: "review",
    id: "equipment-loan",
    version: 1,
    decision: "approve",
  };
  await b.call(id, review, api, 403);
  await a.call(id, review, api);
  const skill = await b.call(id, undefined, "/v1/skills/equipment-loan");
  assert.equal(skill.version, 1);
  const payload = {
    key: randomUUID(),
    id: skill.id,
    version: 1,
    tool: skill.allowedTools[0],
    input: { employee: "A", asset: "B", days: 2, available: true },
  };
  const run = await b.call(id, payload, "/v1/simulations");
  assert.deepEqual(await b.call(id, payload, "/v1/simulations"), run);
  await b.call(id, { ...payload, tool: "forged" }, "/v1/simulations", 422);
  await a.call(id, undefined, "/v1/simulations/" + run.id, 404);
  assert.equal(
    Number(
      (
        await f.pg.query("select count from neural.usage where metric='runs'")
      ).rows.map((x: any) => x.count)[0],
    ),
    1,
  );
  assert.equal(run.result.outcome, "READY");
  await c.call(other, undefined, "/v1/skills/equipment-loan", 404);
  const doc = { title: "Guide", owner: "HR", text: "Payroll goes to Finance." };
  const ref = (await b.call(id, { action: "import", file: doc }, brain)).result;
  assert.match(f.archived[0], new RegExp(id + "/" + ref));
  await a.call(id, { action: "approve", id: ref }, brain);
  assert.equal(
    (await c.call(other, { action: "search", query: "Payroll" }, brain)).result
      .length,
    0,
  );
  const gateway = (provider: string, key?: string) => ({
    action: "gateway",
    config: { provider, model: "mock-cloud", key },
  });
  const credential = randomBytes(32).toString("hex");
  await b.call(id, gateway("openai", credential), undefined, 403);
  await a.call(id, gateway("openai", credential));
  assert.ok(
    !JSON.stringify(await f.pg.query("select * from neural.spaces")).includes(
      credential,
    ),
  );
  await a.call(id, gateway("mock"));
  const submit = async () => {
    const { result } = await b.call(
      id,
      {
        action: "submit",
        kind: "Research brief",
        team: "Auto",
        key: randomUUID(),
        request: "Payroll process",
        useModel: true,
      },
      brain,
    );
    await a.call(id, { action: "release", id: result }, brain);
    return result;
  };
  const cancelled = await submit();
  await a.call(id, { action: "cancel", id: cancelled }, brain);
  assert.equal(await f.engine.tick(), false);
  const job = await submit();
  let calls = 0;
  f.ai.mock = async () => {
    if (!calls++) throw Error();
    return { sources: [1] };
  };
  await f.engine.tick();
  assert.equal(
    (await f.pg.query("select attempts from neural.jobs where status='ready'"))
      .rows.length,
    1,
  );
  await f.pg.exec("update neural.jobs set due=now()");
  await f.engine.tick();
  assert.equal(
    (await a.call(id, undefined, brain)).jobs.find((j: any) => j.id === job)
      .status,
    "Review",
  );
  const s = await f.db.tx(a.id, (q) => space(q, id));
  await assert.rejects(
    f.ai.generate(s, a.id)!({ data: "x", system: "x" }),
    /Usage limit/,
  );
  assert.equal((await a.call(id)).usage.ai, 2);
  assert.equal(calls, 2);
  await c.call(other, gateway("ollama"));
  const { code: pair } = await c.call(other, { action: "pair" });
  const local = await f.db.tx(c.id, (q) => space(q, other));
  const answer = f.ai.generate(local, c.id)!({ system: "test", data: "beta" });
  await new Promise((r) => setTimeout(r, 100));
  await assert.rejects(f.ai.connector("wrong", { action: "poll" }));
  await a.call(id, gateway("ollama"));
  const secondPair = (await a.call(id, { action: "pair" })).code;
  assert.equal(await f.ai.connector(secondPair, { action: "poll" }), null);
  const challenge = await f.ai.connector(pair, { action: "poll" });
  await assert.rejects(
    f.ai.connector(secondPair, {
      action: "complete",
      id: challenge.id,
      answer: { sources: [1] },
    }),
  );
  assert.equal(challenge.request.data, "beta");
  await f.ai.connector(pair, {
    action: "complete",
    id: challenge.id,
    answer: { sources: [1] },
  });
  await assert.rejects(
    f.ai.connector(pair, {
      action: "complete",
      id: challenge.id,
      answer: { sources: [1] },
    }),
  );
  assert.deepEqual(await answer, { sources: [1] });
  await c.call(other, { action: "unpair" });
  await assert.rejects(f.ai.connector(pair, { action: "poll" }));
  assert.throws(() =>
    billing(
      f.db,
      f.ai.plans,
      "https://example.test",
      "sk_live_invalid",
      "whsec_mock",
    ),
  );
  const switched = await submit();
  await a.call(id, gateway("mock"));
  await f.engine.tick();
  assert.equal(
    (await a.call(id, undefined, brain)).jobs.find(
      (j: any) => j.id === switched,
    ).status,
    "Blocked",
  );
  f.ai.plans.team.ai = 4;
  const interrupted = await submit();
  f.ai.mock = async () => {
    await a.call(id, { action: "cancel", id: interrupted }, brain);
    return { sources: [1] };
  };
  await f.engine.tick();
  const aborted = (await a.call(id, undefined, brain)).jobs.find(
    (j: any) => j.id === interrupted,
  );
  assert.equal(aborted.status, "Cancelled");
  assert.equal(aborted.output, undefined);
  f.ai.plans.team.ai = 6;
  const expired = await submit();
  f.ai.mock = async () => {
    await f.pg.query(
      "update neural.jobs set due=now()-interval '1 second' where id=$1",
      [expired],
    );
    return { sources: [1] };
  };
  await f.engine.tick();
  const late = (await a.call(id, undefined, brain)).jobs.find(
    (j: any) => j.id === expired,
  );
  assert.equal(late.output, undefined);
  assert.equal((await a.call(id, undefined, "/api/ops")).jobs.expired, 1);
  f.ai.mock = async () => ({ sources: [1] });
  await f.engine.tick();
  assert.equal(
    (await a.call(id, undefined, brain)).jobs.find((j: any) => j.id === expired)
      .status,
    "Review",
  );
  const ops = await a.call(id, undefined, "/api/ops");
  assert.equal(ops.jobs.retried, 2);
  assert.equal(ops.jobs.failed, 1);
  await b.call(id, undefined, "/api/ops", 403);
  await c.call(id, undefined, "/api/ops", 403);
  assert(!/Payroll|example.test/i.test(f.traces.join("")));
  f.ai.plans.team.runs = 6;
  await b.call(id, { ...payload, key: randomUUID() }, "/v1/simulations", 429);
  assert.deepEqual(await b.call(id, payload, "/v1/simulations"), run);
  const documents = await procedure(c.call, other, a.call, id);
  for (const document of documents)
    assert(
      f.archived.some((path) => path.endsWith(other + "/" + document + ".txt")),
    );
  await a.call(id, { action: "remove", user: b.id });
  await b.call(id, undefined, brain, 403);
  await f.pg.query(
    "update neural.spaces set trial_until=now()-interval '1 day' where id=$1",
    [other],
  );
  await c.call(other, { action: "compile", document: "demo-0" }, api, 402);
  await f.close();
  closed = true;
  const reopened = await postgres(location);
  try {
    const snapshot = await reopened.db.tx(c.id, (q) => space(q, other));
    assert.equal(snapshot.state.workspace.revisions.length, 2);
    assert.equal(snapshot.state.workspace.runs.length, 3);
    const restored = snapshot.state.workspace;
    assert.equal(restored.revisions[0].status, "Published");
    assert.equal(restored.revisions[0].skill.source.id, documents[0]);
    assert(
      restored.audit.some(
        (entry: { event: string; object: string }) =>
          entry.event === "Published" && entry.object === "equipment-loan v1",
      ),
    );
    const saved = await reopened.db.tx(a.id, (q) => space(q, id));
    assert.equal(saved.state.workspace.revisions[0].status, "Published");
    assert.equal(saved.state.workspace.runs.length, 1);
    assert.equal(
      (
        await reopened.db.tx(a.id, (q) =>
          q("select * from neural.jobs where workspace=$1 and status='done'", [
            id,
          ]),
        )
      ).length,
      2,
    );
  } finally {
    await reopened.pg.close();
  }
});
