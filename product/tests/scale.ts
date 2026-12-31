import { SearchCache } from "../server/cloud/search.ts";
import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";

// Fixed seed, 1,200 synthetic sites. Same vocabulary and competing lines in
// each document. The oracle names the intended section independently of FTS.
const index = new SearchCache();
const sites = Array.from({ length: 1200 }, (_, i) => {
  const code = "hub" + String(i).padStart(4, "0");
  return {
    id: crypto.randomUUID(),
    stream: "private:" + code,
    version: 1,
    sha: "",
    title: code + " handbook",
    owner: "Synthetic",
    status: "Current",
    created: "2027-01-01",
    body: [
      "General dispatch records for " + code + ".",
      "Returns at " + code + " require a seal.",
      "Inspect batteries at " + code + " weekly.",
      "Payroll for " + code + " uses queue " + (10000 + i) + ".",
      "Forward travel receipts for " + code + " to Finance.",
      "Archive transfer logs monthly.",
    ].join("\n"),
  };
});
const space = {
  id: crypto.randomUUID(),
  state: { workspace: { docs: [], revisions: [] }, sources: sites },
};
const start = performance.now();
index.find(space, "hub0000 seal");
const cold = performance.now() - start;
assert.equal(index.indexed, 1200);
const targets = [
  ["returns seal", 2],
  ["inspect batteries", 3],
  ["payroll queue", 4],
  ["travel receipts", 5],
] as const;
const times: number[] = [];
let missingIds = 0;
let correct = 0,
  abstained = 0;
for (let n = 0; n < 128; n++) {
  const i = (n * 179) % sites.length,
    d = sites[i],
    code = d.title.split(" ")[0];
  const [query, line] = targets[n % 4];
  const t = performance.now();
  const [hit] = index.find(space, code + " " + query);
  times.push(performance.now() - t);
  if (
    hit?.id === d.id &&
    hit.line === line &&
    hit.quote === d.body.split("\n")[line - 1]
  )
    correct++;
  if (
    n % 4 === 0 &&
    !index.find(space, "hub" + (9000 + n) + " " + query).length
  )
    missingIds++;
  if (n % 4 === 0 && !index.find(space, code + " salary").length) abstained++;
}
assert.equal(index.indexed, 1200);
const old = sites[0];
sites[0] = {
  ...old,
  id: crypto.randomUUID(),
  version: 2,
  body: "Returns at hub0000 require a receipt.",
};
const [changed] = index.find(space, "hub0000 receipt");
assert.equal(changed?.version, 2);
assert.equal(index.indexed, 1201);
assert.equal(index.find(space, "hub0000 seal", false, old.id).length, 0);
assert.equal(index.find(space, "hub0000 receipt", true).length, 0);
const neighbor = {
  id: crypto.randomUUID(),
  state: {
    ...space.state,
    sources: [{ ...sites[0], body: "Returns at hub0000 require a ticket." }],
  },
};
assert.equal(
  index.find(neighbor, "hub0000 ticket")[0].quote,
  "Returns at hub0000 require a ticket.",
);
assert.equal(index.find(space, "hub0000 receipt")[0].quote, sites[0].body);
sites[0].status = "Retired";
assert.equal(
  index.find(space, "hub0000 receipt", false, sites[0].id).length,
  0,
);
index.close();
times.sort((a, b) => a - b);
console.log({
  sources: 1200,
  missingIds,
  lines: 7200,
  exactTop1: [correct, 128],
  unsupported: [abstained, 32],
  changedSourceReindexes: 1,
  coldMs: cold,
  warmP50ms: times[63],
  warmP95ms: times[121],
});
assert.equal(correct, 128);
assert.equal(abstained, 32);
assert.equal(missingIds, 32);
