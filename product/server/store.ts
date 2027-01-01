import { compareSource, policyHistory } from "./impact.ts";
import { isDeepStrictEqual } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  templates,
  canonical,
  check,
  validate,
  evaluate,
  simulate,
  sourceInput,
  ids,
  type Case,
  type Doc,
  type Skill,
  type Input,
  type Id,
} from "./core.ts";
import { compile, type Generate } from "./compiler.ts";

type Revision = {
  skill: Skill;
  status: "Draft" | "Published" | "Rejected";
  results: ReturnType<typeof evaluate>;
  regressions: Case[];
  impact?: ReturnType<typeof replay>;
  correction?: { run: string; note: string; expected: string };
  parent: number;
  mode: string;
};
type Run = {
  key?: string;
  principal?: string;
  actor: string;
  id: string;
  skill: Id;
  version: number;
  input: Input;
  tool: string;
  result: ReturnType<typeof simulate>;
  resolvedBy?: string;
  reviewOf?: string;
};
export type State = {
  docs: Doc[];
  revisions: Revision[];
  runs: Run[];
  audit: { time: string; event: string; object: string; actor: string }[];
};
const key = z.string().min(1).max(120);
const target = { id: z.enum(ids), version: z.number().int().positive() };
export const execution = z.strictObject({
  ...target,
  key: z.uuid().optional(),
  tool: key,
  input: z.record(
    z.string().max(40),
    z.union([z.string().max(200), z.number(), z.boolean()]),
  ),
});
const decision = z.enum(["approve", "reject"]);
export const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("import"), doc: sourceInput }),
  z.strictObject({ action: z.literal("authorize"), document: key }),
  z.strictObject({ action: z.literal("compile"), document: key }),
  z.strictObject({
    action: z.literal("review"),
    ...target,
    decision,
    acceptChanges: z.literal(true).optional(),
  }),
  z.strictObject({ action: z.literal("resolve"), run: key, decision }),
  z.strictObject({
    action: z.literal("propose"),
    run: key,
    text: sourceInput.shape.text,
    note: z.string().trim().min(1).max(500),
    expected: key,
  }),
  z.strictObject({ action: z.literal("evaluate"), ...target }),
  z.strictObject({ action: z.literal("simulate"), ...execution.shape }),
]);
export type Command = z.infer<typeof command>;
export interface AgentPort {
  outcome(id: string): Run;
  retrieve(id: Id): Skill;
  execute(request: z.infer<typeof execution>): Run;
}
export function latest(state: State, id: Id) {
  return state.revisions.findLast(
    (r) => r.skill.id === id && r.status === "Published",
  );
}
export { policyHistory } from "./impact.ts";
function assertFresh(s: State, doc: Doc) {
  check(
    !policyHistory(s).some(
      (d) => d.title === doc.title && d.version > doc.version,
    ),
    "Source superseded. Review the current procedure.",
  );
}
// Replay the previous published contract and the latest 20 original
// simulations. Persist decision labels only, never a second copy of inputs.
function replay(
  s: State,
  previous: Revision,
  next: Skill,
  document: Doc,
  selected?: string[],
) {
  const old = previous.skill;
  const runs = s.runs
    .filter(
      (r) =>
        !r.reviewOf &&
        r.skill === old.id &&
        r.version === old.version &&
        (!selected || selected.includes(r.id)),
    )
    .slice(-20);
  const cases = [
    ...old.testCases,
    ...runs.map((r, i) => ({
      name: "Previous run " + (i + 1),
      input: r.input,
      expected: r.result.outcome,
    })),
  ];
  const changes = cases.flatMap((c) => {
    const actual = simulate(
      next,
      document,
      next.allowedTools[0],
      structuredClone(c.input),
    ).outcome;
    return c.expected === actual
      ? []
      : [{ name: c.name, before: c.expected, after: actual }];
  });
  return { tested: cases.length, changes, sample: runs.map((r) => r.id) };
}
export class Workspace implements AgentPort {
  db: DatabaseSync;
  principal?: string;
  generate?: Generate;
  constructor(file: string, generate?: Generate) {
    this.generate = generate;
    this.db = new DatabaseSync(file);
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY, body TEXT NOT NULL)",
    );
    const initial: State = {
      docs: templates.map((t, i) => ({
        ...t,
        id: "demo-" + i,
        version: 1,
        approved: true,
      })),
      revisions: [],
      runs: [],
      audit: [],
    };
    this.db
      .prepare("INSERT OR IGNORE INTO workspace VALUES(1,?)")
      .run(JSON.stringify(initial));
  }
  read(): State {
    return JSON.parse(
      this.db.prepare("SELECT body FROM workspace WHERE id=1").get()!
        .body as string,
    );
  }
  // Always reread after awaiting the provider. Synchronous transactions protect version and gate checks.
  write<T>(change: (state: State) => T) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const s = this.read(),
        value = change(s);
      this.db
        .prepare("UPDATE workspace SET body=? WHERE id=1")
        .run(JSON.stringify(s));
      this.db.exec("COMMIT");
      return value;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  outcome(id: string) {
    const s = this.read();
    const run = s.runs.find(
      (r) =>
        r.id === id && r.actor === "Agent" && r.principal === this.principal,
    );
    check(run, "Unknown agent request.");
    return s.runs.find((r) => r.reviewOf === run.id) ?? run;
  }
  retrieve(id: Id) {
    const s = this.read();
    const r = latest(s, id);
    check(r, "No published skill.");
    assertFresh(s, documentFor(s, r.skill));
    return r.skill;
  }
  execute(request: z.infer<typeof execution>, actor = "Agent") {
    const { id, version, input, tool, key } = execution.parse(request);
    return this.write((s) => {
      if (key) {
        const prior = s.runs.find(
          (r) =>
            !r.reviewOf &&
            r.actor === actor &&
            r.principal === this.principal &&
            r.key === key,
        );
        if (prior) {
          check(
            prior.skill === id &&
              prior.version === version &&
              prior.tool === tool &&
              isDeepStrictEqual(prior.input, input),
            "Request key already used.",
          );
          return prior;
        }
      }
      const rev = latest(s, id);
      check(
        rev?.skill.version === version,
        "Only the current published version can run.",
      );
      assertFresh(s, documentFor(s, rev.skill));
      const run = {
        actor,
        ...(key ? { key } : {}),
        ...(this.principal ? { principal: this.principal } : {}),
        id: randomUUID(),
        skill: id,
        version,
        input,
        tool,
        result: simulate(rev.skill, documentFor(s, rev.skill), tool, input),
      };
      s.runs.push(run);
      log(
        s,
        "Simulated · " + run.result.outcome,
        id + " v" + version + " / " + run.id,
        actor,
      );
      return run;
    });
  }
  async dispatch(raw: unknown) {
    const c = command.parse(raw);
    if (c.action === "simulate") {
      const { action, ...args } = c;
      return this.execute(args, "Operator").id;
    }
    if (c.action === "compile" || c.action === "propose") {
      const before = this.read();
      const run =
        c.action === "propose"
          ? before.runs.find((r) => r.id === c.run)
          : undefined;
      let doc: Doc;
      if (c.action === "compile") {
        const d = before.docs.find((x) => x.id === c.document);
        check(d, "Unknown source.");
        check(
          !before.revisions.some(
            (r) =>
              r.correction &&
              r.skill.source.id === d.id &&
              r.status !== "Published",
          ),
          "Unpublished corrections must follow the original review.",
        );
        assertFresh(before, d);
        doc = d;
      } else {
        check(run && !run.reviewOf, "Select an original simulation.");
        const active = latest(before, run.skill);
        check(
          active?.skill.version === run.version,
          "Run the latest version first.",
        );
        const source = documentFor(before, active.skill);
        assertFresh(before, source);
        check(
          c.text !== source.text && run.result.outcome !== c.expected,
          "Change the source and select a different expected decision.",
        );
        doc = newDoc(
          before,
          { title: source.title, owner: source.owner, text: c.text },
          true,
        );
      }
      const id = canonical(doc, 1).id;
      const parent = latest(before, id)?.skill.version ?? 0;
      check(!run || run.skill === id, "Correction must target the same skill.");
      const version = nextVersion(before, id);
      const skill = await compile(doc, version, this.generate);
      return this.write((s) => {
        check(
          nextVersion(s, id) === version &&
            (latest(s, id)?.skill.version ?? 0) === parent,
          "Stale draft. Retry.",
        );
        const active = latest(s, id);
        if (run && active) assertFresh(s, documentFor(s, active.skill));
        check(
          !active || active.skill.source.id !== doc.id,
          "Source already published.",
        );
        check(
          !s.revisions.some(
            (r) => r.status === "Draft" && r.skill.source.id === doc.id,
          ),
          "Draft already exists.",
        );
        const regressions = [...(active?.regressions ?? [])];
        let correction;
        if (c.action === "propose" && run) {
          check(
            skill.expectedOutputs.includes(c.expected),
            "Invalid expected outcome.",
          );
          check(
            newDoc(s, doc, true).version === doc.version,
            "Source changed. Retry.",
          );
          correction = { run: run.id, note: c.note, expected: c.expected };
          regressions.push({
            name: "Correction v" + version,
            input: structuredClone(run.input),
            expected: c.expected,
          });
          s.docs.push(doc);
          log(s, "Authorized revised source", doc.title + " v" + doc.version);
        }
        const results = evaluate(skill, doc, regressions);
        const impact = active ? replay(s, active, skill, doc) : undefined;
        if (impact)
          log(
            s,
            "Regression replay",
            id +
              " v" +
              version +
              " · " +
              impact.tested +
              " checked · " +
              impact.changes.length +
              " changed",
          );
        s.revisions.push({
          skill,
          status: "Draft",
          parent,
          results,
          regressions,
          impact,
          correction,
          mode: this.generate ? "LLM" : "Offline",
        });
        log(
          s,
          correction ? "Proposed correction" : "Compiled draft",
          id + " v" + version,
        );
        return id + "@" + version;
      });
    }
    return this.write((s) => {
      if (c.action === "import") {
        const d = newDoc(s, c.doc, false);
        s.docs.push(d);
        log(s, "Imported", d.title + " v" + d.version);
        return d.id;
      }
      if (c.action === "authorize") {
        const d = s.docs.find((x) => x.id === c.document);
        check(d && !d.approved, "Source missing or already authorized.");
        const diff = compareSource(s, d);
        assertFresh(s, d);
        if (diff) {
          check(diff.lines.length > 0, "Source content is unchanged.");
          if (diff.affected.length) {
            const target = canonical({ ...d, approved: true }, 1).id;
            check(
              diff.affected.every((r) => r.id === target),
              "Changed skill identity. Import a separate policy.",
            );
            log(
              s,
              "Source changed",
              d.title +
                " v" +
                d.version +
                " · affects " +
                diff.affected.map((r) => r.id + " v" + r.version).join(", "),
            );
          }
        }
        d.approved = true;
        log(s, "Authorized", d.title + " v" + d.version);
        return d.id;
      }
      if (c.action === "resolve") {
        const run = s.runs.find((x) => x.id === c.run);
        check(
          run && !run.resolvedBy && run.result.outcome.endsWith("_REVIEW"),
          "No pending gate.",
        );
        const live = latest(s, run.skill);
        check(
          live?.skill.version === run.version,
          "Version changed. Run again.",
        );
        assertFresh(s, documentFor(s, live.skill));
        const id = randomUUID();
        run.resolvedBy = id;
        const result =
          c.decision === "approve"
            ? simulate(
                live.skill,
                documentFor(s, live.skill),
                run.tool,
                run.input,
                true,
              )
            : {
                ...run.result,
                outcome: "DENIED",
                reason: "Reviewer declined the simulation.",
              };
        s.runs.push({
          ...run,
          id,
          resolvedBy: undefined,
          reviewOf: run.id,
          result,
        });
        log(s, "Gate · " + c.decision, run.skill + " / " + run.id);
        return id;
      }
      const rev = s.revisions.find(
        (r) => r.skill.id === c.id && r.skill.version === c.version,
      );
      check(rev, "Version missing.");
      const ref = c.id + " v" + c.version;
      const doc = documentFor(s, rev.skill);
      validate(rev.skill, doc, c.version);
      const results = evaluate(rev.skill, doc, rev.regressions);
      if (c.action === "evaluate") {
        rev.results = results;
        log(s, "Reran tests", ref);
      } else {
        check(rev.status === "Draft", "Review is closed.");
        if (c.decision === "approve") {
          check(
            (latest(s, c.id)?.skill.version ?? 0) === rev.parent,
            "Newer publication exists. Recompile.",
          );
          check(
            results.every((r) => r.pass),
            "Regression failed. Publication blocked.",
          );
          assertFresh(s, doc);
          if (rev.impact) {
            const previous = latest(s, c.id);
            check(previous, "Missing previous publication.");
            // Review the exact same bounded sample even if another run arrived.
            const verified = replay(
              s,
              previous,
              rev.skill,
              doc,
              rev.impact.sample,
            );
            check(
              isDeepStrictEqual(verified, rev.impact),
              "Replay changed. Regenerate the draft.",
            );
            if (verified.changes.length && !rev.correction) {
              check(
                c.acceptChanges,
                "Confirm the changed decisions before publishing.",
              );
              log(
                s,
                "Changes accepted",
                ref + " · " + verified.changes.length + " changed decisions",
              );
            }
          }
          rev.status = "Published";
        } else rev.status = "Rejected";
        log(s, rev.status, ref);
      }
      return ref;
    });
  }
}
function newDoc(
  s: State,
  fields: z.infer<typeof sourceInput>,
  approved: boolean,
): Doc {
  const { title, owner, text } = fields;
  return {
    title,
    owner,
    text,
    id: randomUUID(),
    approved,
    version: 1 + s.docs.filter((d) => d.title === title).length,
  };
}
function documentFor(s: State, skill: Skill) {
  const d = s.docs.find((x) => x.id === skill.source.id);
  check(d?.approved, "Missing authorized document.");
  return d;
}
function nextVersion(s: State, id: Id) {
  return 1 + s.revisions.filter((r) => r.skill.id === id).length;
}
function log(s: State, event: string, object: string, actor = "Operator") {
  s.audit.push({ time: new Date().toISOString(), event, object, actor });
}
