import { Brain } from "../server/brain.ts";
import { Workspace } from "../server/store.ts";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
const b = new Brain(new Workspace(":memory:"));
b.bootstrap();
const id = (await b.dispatch(
  {
    action: "submit",
    key: crypto.randomUUID(),
    kind: "Email draft",
    team: "Auto",
    request: "Explain how to build and preview our app with Vite",
    useModel: true,
  },
  true,
)) as string;
await b.dispatch({ action: "release", id });
await b.dispatch({ action: "run", id }, true);
const j = b.job(id);
console.log(j.status, j.team, j.output);
assert.equal(j.status, "Review");
assert.equal(j.team, "Engineering");
assert.equal(j.evidence.length, 2);
assert.ok(
  j.output?.includes("vite build") && j.output.includes("vite preview"),
);
assert.deepEqual(j.evidence.map((e) => e.line).sort(), [8, 9]);
if (process.env.EXAMPLE_DIR) {
  const body =
    j.output +
    "\n\nhttps://github.com/abdalrahimmakkawi/NeuralOS/blob/" +
    j.evidence[0].sha +
    "/package.json#L8-L9";
  writeFileSync(
    process.env.EXAMPLE_DIR + "/Engineering-draft.eml",
    "X-Unsent: 1\r\nSubject: NeuralOS build and preview scripts\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" +
      Buffer.from(body)
        .toString("base64")
        .match(/.{1,76}/g)!
        .join("\r\n"),
  );
}
b.db.close();
