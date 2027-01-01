import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Workspace } from "../server/store.ts";
import { compareSource } from "../server/impact.ts";
import { templates } from "../server/core.ts";
import { POLICY_V1, POLICY_V2 } from "../baseline/engine.mjs";

test("one policy change identifies its dependent skill, replays past decisions and gates publication", async (t) => {
  const w = new Workspace(":memory:"),
    other = new Workspace(":memory:");
  t.after(() => {
    w.db.close();
    other.db.close();
  });
  const ingest = async (text: string) =>
    w.dispatch({
      action: "import",
      doc: { title: "Field equipment loans", owner: "Aster Fieldworks", text },
    });
  const approve = (document: string) =>
    w.dispatch({ action: "authorize", document });
  const compile = (document: string) =>
    w.dispatch({ action: "compile", document });
  const publish = (version: number, acceptChanges?: true) =>
    w.dispatch({
      action: "review",
      id: "equipment-loan",
      version,
      decision: "approve",
      acceptChanges,
    });
  const example = {
    ...templates[0],
    id: "test-1",
    approved: false,
    version: 2,
  };
  assert.equal(compareSource(w.read(), example), undefined);
  const first = await ingest(POLICY_V1);
  await approve(first);
  await compile(first);
  await publish(1);
  await compile("demo-1");
  await w.dispatch({
    action: "review",
    id: "internal-routing",
    version: 1,
    decision: "approve",
  });
  const run = (version: number, days: number) =>
    w.execute({
      id: "equipment-loan",
      version,
      tool: "preview_loan",
      key: randomUUID(),
      input: { employee: "E-9", asset: "Kit-2", available: true, days },
    });
  const cases = [
    [1, "READY", "READY"],
    [5, "READY", "READY"],
    [6, "READY", "MANAGER_REVIEW"],
    [7, "READY", "MANAGER_REVIEW"],
    [8, "MANAGER_REVIEW", "MANAGER_REVIEW"],
    [14, "MANAGER_REVIEW", "MANAGER_REVIEW"],
    [15, "REJECTED", "REJECTED"],
  ] as const;
  const prior = w.read().revisions[0];
  for (const [d, expected] of cases)
    assert.equal(run(1, d).result.outcome, expected);
  const same = await ingest(POLICY_V1);
  await assert.rejects(approve(same), /unchanged/);
  const swapped = await ingest(templates[1].text);
  await assert.rejects(approve(swapped), /identity/);
  const start = performance.now();
  const next = await ingest(POLICY_V2);
  const state = w.read(),
    doc = state.docs.find((d) => d.id === next)!;
  const diff = compareSource(state, doc)!;
  assert.deepEqual(diff.lines, [5]);
  assert.deepEqual(diff.affected, [
    { id: "equipment-loan", version: 1, source: first },
  ]);
  assert.equal(compareSource(other.read(), doc), undefined);
  assert.equal(w.retrieve("equipment-loan").version, 1);
  await approve(next);
  assert.throws(() => run(1, 6), /superseded/);
  assert.equal(w.retrieve("internal-routing").version, 1);
  await compile(next);
  const draft = w.read().revisions.at(-1)!;
  assert.equal(draft.status, "Draft");
  assert.ok(draft.results.every((r) => r.pass));
  assert.equal(
    draft.impact?.changes.filter((c) => c.name.startsWith("Previous run"))
      .length,
    2,
  );
  await assert.rejects(publish(2), /Confirm/);
  assert.throws(() => run(2, 6));
  await publish(2, true);
  const elapsedMs = performance.now() - start;
  for (const [d, , expected] of cases)
    assert.equal(run(2, d).result.outcome, expected);
  assert.deepEqual(w.read().revisions[0], prior);
  assert.ok(w.read().audit.some((a) => a.event === "Changes accepted"));
  assert.throws(() => other.retrieve("equipment-loan"));
  console.log(
    JSON.stringify({
      case: "Aster policy",
      tested: cases.length * 2,
      changedLine: diff.lines,
      affected: diff.affected.length,
      elapsedMs,
      regressions: draft.results.length,
      replayed: draft.impact?.tested,
      changed: draft.impact?.changes.length,
      providerCalls: 0,
    }),
  );
});
