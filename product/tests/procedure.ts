import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { POLICY_V1, POLICY_V2 } from "../baseline/engine.mjs";
import type { State } from "../server/store.ts";

type Call = (
  workspace: string,
  body?: unknown,
  path?: string,
  status?: number,
) => Promise<any>;
export async function procedure(
  owner: Call,
  wid: string,
  outsider: Call,
  other: string,
) {
  const api = "/api/commands",
    brain = "/api/brain",
    simulate = "/v1/simulations",
    skill = "/v1/skills/equipment-loan";
  const command = async (body: unknown, status = 200) =>
    (await owner(wid, body, api, status)).ref;
  const state = async (): Promise<State> => owner(wid, undefined, "/api/state");
  const search = { action: "search", query: "manager approval" };
  const lookup = async () => (await owner(wid, search, brain)).result;
  const title = "Synthetic field kit loans";
  await owner(wid, {
    action: "gateway",
    config: { provider: "offline", model: "Rules" },
  });
  const document = await command({
    action: "import",
    doc: { title, owner: "Synthetic IT", text: POLICY_V1 },
  });
  assert.deepEqual(await lookup(), []);
  await command({ action: "authorize", document });
  const [v1] = await lookup();
  assert.equal(v1.id, document);
  assert.equal(v1.line, 5);
  assert.equal(v1.quote, "Require manager approval above 7 days.");
  assert.deepEqual((await owner(wid, search, "/v1/brain")).result, []);
  await command({ action: "compile", document });
  const review = {
    action: "review",
    id: "equipment-loan",
    version: 1,
    decision: "approve",
  };
  const request = {
    key: randomUUID(),
    id: review.id,
    version: 1,
    tool: "preview_loan",
    input: { employee: "EX-1", asset: "KIT-1", days: 6, available: true },
  };
  await owner(wid, request, simulate, 422);
  await command(review);
  const first = await owner(wid, request, simulate);
  assert.equal(first.result.outcome, "READY");
  assert.equal(first.result.preview.payload.durationDays, 6);
  assert.equal(first.result.externalActions, 0);
  const before = await state();
  const audit = before.audit.find(
    (e) => e.event === "Published" && e.object === "equipment-loan v1",
  );
  assert(audit);
  await command({
    action: "propose",
    text: POLICY_V2,
    note: "Manager above five days",
    expected: "MANAGER_REVIEW",
    run: first.id,
  });
  assert.deepEqual((await lookup())[0], v1);
  assert.equal((await owner(wid, undefined, skill)).version, 1);
  await command({ ...review, version: 2 });
  const [v2] = await lookup();
  assert.equal(v2.version, 2);
  assert.equal(v2.line, 5);
  assert.equal(v2.quote, "Require manager approval above 5 days.");
  assert.notEqual(v2.id, v1.id);
  assert.deepEqual(
    (await owner(wid, { ...search, source: document }, brain)).result,
    [],
  );
  assert.deepEqual(await owner(wid, request, simulate), first);
  await owner(wid, { ...request, key: randomUUID() }, simulate, 422);
  const updated = { ...request, key: randomUUID(), version: 2 };
  await owner(
    wid,
    { ...updated, input: { ...request.input, approved: true } },
    simulate,
    422,
  );
  const second = await owner(wid, updated, simulate);
  assert.equal(second.result.outcome, "MANAGER_REVIEW");
  assert.equal(second.result.preview, null);
  assert(
    second.result.citations.some(
      (c: any) =>
        c.document === v2.id &&
        c.version === 2 &&
        c.line === 5 &&
        c.quote === v2.quote,
    ),
  );
  const resolve = { action: "resolve", run: second.id, decision: "approve" };
  await outsider(wid, resolve, api, 403);
  await command(resolve);
  await command(resolve, 422);
  const approved = await owner(wid, undefined, simulate + "/" + second.id);
  assert.equal(approved.result.outcome, "READY");
  assert.equal(approved.reviewOf, second.id);
  assert.equal(approved.result.externalActions, 0);
  const after = await state();
  assert.equal(after.runs.length, 3);
  assert.deepEqual(after.revisions[0], before.revisions[0]);
  assert.deepEqual(after.runs[0], before.runs[0]);
  assert.deepEqual(
    after.audit.find(
      (e) => e.event === "Published" && e.object === "equipment-loan v1",
    ),
    audit,
  );
  assert.equal(after.docs.find((d) => d.id === document)?.text, POLICY_V1);
  assert(after.revisions[1].results.every((r) => r.pass));
  for (const path of ["/api/state", brain, skill, simulate + "/" + first.id])
    await outsider(wid, undefined, path, 403);
  await outsider(wid, search, brain, 403);
  await outsider(other, { action: "source", id: document }, brain, 422);
  assert.deepEqual(
    (await outsider(other, { ...search, source: document }, brain)).result,
    [],
  );
  await outsider(other, undefined, simulate + "/" + first.id, 404);
  assert(
    !JSON.stringify(await outsider(other, undefined, "/api/state")).includes(
      document,
    ),
  );
  console.log(
    "HTTP acceptance: L5 7→5 days, READY → MANAGER_REVIEW → human READY, old publication and audit unchanged, replay and tenant denials passed.",
  );
  return [document, v2.id] as string[];
}
