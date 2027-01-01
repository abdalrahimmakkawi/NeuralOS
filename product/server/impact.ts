import type { State } from "./store.ts";
import type { Doc } from "./core.ts";

// Existing procedure streams use an exact workspace-local title. No fuzzy or
// cross-workspace matches. Citations keep their original line positions.
export function compareSource(state: State, next: Doc) {
  const held = new Set(
    state.revisions
      .filter((r) => r.correction && r.status !== "Published")
      .map((r) => r.skill.source.id),
  );
  const published = new Set(
    state.revisions
      .filter((r) => r.status === "Published")
      .map((r) => r.skill.source.id),
  );
  const prior = state.docs
    .filter(
      (d) =>
        d.title === next.title &&
        d.approved &&
        (!d.id.startsWith("demo-") || published.has(d.id)) &&
        d.version < next.version &&
        !held.has(d.id),
    )
    .sort((a, b) => b.version - a.version)[0];
  if (!prior) return;
  const before = prior.text.split(/\r?\n/),
    after = next.text.split(/\r?\n/);
  const lines = Array.from(
    { length: Math.max(before.length, after.length) },
    (_, i) => i + 1,
  ).filter((n) => before[n - 1] !== after[n - 1]);
  const affected = state.revisions
    .filter(
      (r, i, all) =>
        r.status === "Published" &&
        r.skill.source.title === next.title &&
        r.skill.source.version < next.version &&
        !all
          .slice(i + 1)
          .some((x) => x.status === "Published" && x.skill.id === r.skill.id),
    )
    .map((r) => ({
      id: r.skill.id,
      version: r.skill.version,
      source: r.skill.source.id,
    }));
  return { prior, lines, affected };
}

// An ordinary authorization takes effect immediately. Proposed corrections
// stay isolated until publication and never displace a source on rejection.
export function policyHistory(s: State) {
  const withheld = new Set(
    s.revisions
      .filter((r) => r.correction && r.status !== "Published")
      .map((r) => r.skill.source.id),
  );
  return s.docs.filter(
    (d) => d.approved && !withheld.has(d.id) && !d.id.startsWith("demo-"),
  );
}
