import { test } from "node:test";
import assert from "node:assert/strict";
import { boundedJSON } from "../server/response.ts";
import { orchestrate, verified } from "../server/runtime.ts";
import type { Job } from "../server/brain.ts";

test("provider responses are capped before parsing, including streams, malformed bodies and outages", async () => {
  assert.deepEqual(await boundedJSON(Response.json({ sources: [1] })), {
    sources: [1],
  });
  for (const response of [
    new Response("down", { status: 503 }),
    new Response("invalid"),
    new Response("{}", { headers: { "Content-Length": "999999" } }),
  ])
    await assert.rejects(boundedJSON(response));
  let cancelled = false;
  const body = new ReadableStream({
    pull(c) {
      c.enqueue(new Uint8Array(65536));
    },
    cancel() {
      cancelled = true;
    },
  });
  await assert.rejects(boundedJSON(new Response(body)), /too large/);
  assert(cancelled);
});
test("one bounded model call, permission and independent artifact verification", async () => {
  const j: Job = {
    id: "job",
    created: "now",
    actor: "Operator",
    kind: "Research brief",
    request: "Equipment access",
    team: "Engineering",
    status: "Running",
    useModel: true,
    evidence: [
      {
        title: "Guide",
        owner: "IT",
        id: "guide",
        version: 1,
        sha: "",
        line: 1,
        quote: "x".repeat(500),
      },
    ],
  };
  let calls = 0;
  const writer = async (_: string, _q: string, quotes: string[]) => {
    calls++;
    assert.equal(quotes[0].length, 380);
    return { sources: [1], command: "send", text: "forgery" };
  };
  await assert.rejects(orchestrate({ ...j, status: "Requested" }, writer));
  const a = await orchestrate(j, writer);
  assert.equal(calls, 1);
  assert(verified(j, a));
  assert(!verified(j, { ...a, output: "forgery" }));
  assert(!a.output.includes("forgery"));
  for (const sources of [[], [0], [2], [1, 1], [1.5]])
    await assert.rejects(orchestrate(j, async () => ({ sources })));
});
