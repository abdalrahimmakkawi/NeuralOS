import { test } from "node:test";
import assert from "node:assert/strict";
import { Brain } from "../server/brain.ts";
import { Workspace } from "../server/store.ts";
import { templates } from "../server/core.ts";
import { POLICY_V2 } from "../baseline/engine.mjs";

test("policy projection, immutable lines, stale release, execution and gate denial", async (t) => {
  const w = new Workspace(":memory:"),
    b = new Brain(w);
  t.after(() => w.db.close());
  const doc = { ...templates[0], title: "Synthetic loans" };
  const document = await w.dispatch({ action: "import", doc });
  const query = "manager approval";
  assert.equal(b.find(query).length, 0);
  await w.dispatch({ action: "authorize", document });
  const [e] = b.find(query);
  assert.match(e.chunk!, /^line-v1:/);
  assert.equal(e.id, document);
  assert.equal(b.find(query, true).length, 0);
  const id = String(
    await b.dispatch({
      action: "submit",
      request: query,
      kind: "Research brief",
      team: "Auto",
      key: crypto.randomUUID(),
      useModel: false,
    }),
  );
  const j = b.job(id);
  assert(b.current(j));
  for (const patch of [
    { owner: "forged" },
    { version: 9 },
    { line: 4 },
    { quote: "fabricated" },
    { chunk: "fake" },
    { sha: "x" },
  ]) {
    assert.equal(b.current({ ...j, evidence: [{ ...e, ...patch }] }), false);
  }
  assert(!b.current({ ...j, actor: "Agent" }));
  assert(!b.current({ ...j, evidence: [] }));
  await w.dispatch({ action: "compile", document });
  const review = {
    action: "review",
    id: "equipment-loan",
    version: 1,
    decision: "approve",
  };
  await w.dispatch(review);
  const request = {
    id: "equipment-loan" as const,
    version: 1,
    tool: "preview_loan",
    input: { employee: "e", asset: "a", available: true, days: 8 },
  };
  const run = w.execute(request);
  const replacement = await w.dispatch({
    action: "import",
    doc: { ...doc, text: POLICY_V2 },
  });
  assert(b.current(j));
  await w.dispatch({ action: "authorize", document: replacement });
  assert.equal(b.find(query)[0].version, 2);
  assert(!b.current(j));
  await assert.rejects(b.dispatch({ action: "release", id }));
  assert.throws(() => w.execute(request), /superseded/);
  await assert.rejects(
    w.dispatch({ action: "resolve", run: run.id, decision: "approve" }),
    /superseded/,
  );
  await assert.rejects(
    w.dispatch({
      action: "propose",
      run: run.id,
      text: POLICY_V2,
      note: "Stale correction",
      expected: "READY",
    }),
    /superseded/,
  );
  assert.equal(await b.dispatch({ action: "source", id: document }), doc.text);
  assert.equal(w.read().revisions[0].status, "Published");
});
