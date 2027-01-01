import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canonical,
  templates,
  simulate,
  samples,
  evaluate,
} from "../server/core.ts";
test("loan source to validated preview and regression", () => {
  const d = { ...templates[0], id: "source", version: 1, approved: true };
  const s = canonical(d, 1);
  assert.equal(simulate(s, d, "preview_loan", samples[s.id]).outcome, "READY");
  assert.ok(evaluate(s, d).every((x) => x.pass));
  assert.throws(() => simulate(s, d, "reserve", samples[s.id]));
});
