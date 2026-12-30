import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import * as legacy from "../baseline/engine.mjs";

export const ids = [
  "equipment-loan",
  "internal-routing",
  "employee-onboarding",
] as const;
export type Id = (typeof ids)[number];
export const templates = [
  {
    title: "Equipment loan policy",
    owner: "IT Operations",
    text: legacy.POLICY_V1,
  },
  {
    title: "Internal request routing",
    owner: "Service Desk",
    text: "Skill: internal-routing\nRequire requester ID and category.\nRoute hardware to IT.\nRoute payroll to Finance.\nRequire lead approval for urgent requests.\nEscalate unknown categories.",
  },
  {
    title: "New employee onboarding",
    owner: "People Operations",
    text: "Skill: employee-onboarding\nRequire employee ID and department.\nReject unsigned contracts.\nRequire HR approval for contractors.\nPrepare standard checklist.",
  },
];
const integer = z.number().int().positive();
const short = z
  .string()
  .min(1)
  .max(120)
  .refine((v) => v.trim() === v);
export const sourceInput = z.strictObject({
  title: short,
  owner: short,
  text: z
    .string()
    .min(1)
    .max(4000)
    .refine((t) => !!t.trim() && !t.includes("\0")),
});
export type Doc = z.infer<typeof sourceInput> & {
  id: string;
  version: number;
  approved: boolean;
};
const scalar = z.union([z.string(), z.number(), z.boolean()]);
const input = z.record(z.string(), scalar);
export type Input = z.infer<typeof input>;
const citation = z.strictObject({
  document: short,
  version: integer,
  line: integer,
  quote: z.string().min(1),
});
export const rule = z.strictObject({ key: short, value: scalar, citation });
const testCase = z.strictObject({ name: short, input, expected: short });
export type Case = z.infer<typeof testCase>;
export const schema = z.strictObject({
  schemaVersion: z.literal(2),
  id: z.enum(ids),
  version: integer,
  source: z.strictObject({
    id: short,
    title: short,
    owner: short,
    version: integer,
  }),
  inputs: z.record(z.string(), z.enum(["string", "integer", "boolean"])),
  rules: z.array(rule).min(1),
  approvalGates: z.array(z.strictObject({ role: short, rule: short })).min(1),
  allowedTools: z.array(short).length(1),
  escalationConditions: z.array(short).min(1),
  expectedOutputs: z.array(short).min(1),
  testCases: z.array(testCase).min(1),
});
export type Skill = z.infer<typeof schema>;
export const jsonSchema = z.toJSONSchema(schema);
export const registry = {
  "equipment-loan": {
    tool: "preview_loan",
    inputs: {
      employee: "string",
      asset: "string",
      days: "integer",
      available: "boolean",
    },
    role: "Manager",
    gate: "approvalAbove",
    outputs: ["READY", "MANAGER_REVIEW", "REJECTED", "NEEDS_INFO"],
  },
  "internal-routing": {
    tool: "preview_route",
    inputs: { requester: "string", category: "string", urgent: "boolean" },
    role: "Lead",
    gate: "urgent",
    outputs: [
      "IT",
      "Finance",
      "People",
      "LEAD_REVIEW",
      "ESCALATE",
      "NEEDS_INFO",
    ],
  },
  "employee-onboarding": {
    tool: "preview_checklist",
    inputs: {
      employee: "string",
      department: "string",
      signed: "boolean",
      contractor: "boolean",
    },
    role: "HR",
    gate: "contractor",
    outputs: ["STANDARD", "REMOTE", "HR_REVIEW", "REJECTED", "NEEDS_INFO"],
  },
} as const;
export const samples: Record<Id, Input> = {
  "equipment-loan": {
    employee: "EMP-12",
    asset: "CAM-04",
    days: 6,
    available: true,
  },
  "internal-routing": {
    requester: "EMP-42",
    category: "hardware",
    urgent: false,
  },
  "employee-onboarding": {
    employee: "EMP-87",
    department: "Design",
    signed: true,
    contractor: true,
  },
};
export function check(value: unknown, msg: string): asserts value {
  if (!value) throw new Error(msg);
}
function loanRules(text: string) {
  return legacy.compile(text, 1).rules as Record<
    string,
    { value: string | number | boolean; source: { line: number } }
  >;
}
export function canonical(doc: Doc, version: number): Skill {
  check(doc.approved, "Authorize this source first.");
  const lines = doc.text.split(/\r?\n/);
  const id = z.enum(ids).parse(
    lines
      .find((l) => l.trim())
      ?.trim()
      .replace(/^Skill: /, ""),
  );
  const spec = registry[id];
  const rules: Skill["rules"] = [];
  function add(key: string, value: RuleValue, line: number) {
    rules.push({
      key,
      value,
      citation: {
        document: doc.id,
        version: doc.version,
        line,
        quote: lines[line - 1],
      },
    });
  }
  if (id === ids[0]) {
    const facts = loanRules(doc.text);
    for (const key of [
      "skill",
      "required",
      "availability",
      "maxDays",
      "approvalAbove",
    ])
      add(key, facts[key].value, facts[key].source.line);
  } else {
    const format: [string, RegExp][] =
      id === ids[1]
        ? [
            ["skill", /^Skill: (internal-routing)$/],
            ["required", /^Require requester ID and category\.$/],
            ["hardware", /^Route hardware to (IT|Finance|People)\.$/],
            ["payroll", /^Route payroll to (IT|Finance|People)\.$/],
            ["urgent", /^Require lead approval for urgent requests\.$/],
            ["unknown", /^Escalate unknown categories\.$/],
          ]
        : [
            ["skill", /^Skill: (employee-onboarding)$/],
            ["required", /^Require employee ID and department\.$/],
            ["signed", /^Reject unsigned contracts\.$/],
            ["contractor", /^Require HR approval for contractors\.$/],
            ["checklist", /^Prepare (standard|remote) checklist\.$/],
          ];
    const rows = lines
      .map((s, i) => ({ s: s.trim(), line: i + 1 }))
      .filter((x) => x.s);
    check(
      rows.length === format.length,
      "Missing, duplicate or unsupported policy statement.",
    );
    format.forEach(([key, re], i) => {
      const row = rows[i],
        match = re.exec(row.s);
      check(match, "Invalid or conflicting statement at line " + row.line);
      add(key, match[1] ?? true, row.line);
    });
  }
  const val = (key: string) => rules.find((r) => r.key === key)!.value;
  const example = (name: string, fields: Input, expected: string) => ({
    name,
    input: { ...samples[id], ...fields },
    expected,
  });
  const testCases = [
    example(
      "Missing identifier",
      id === ids[1] ? { requester: "" } : { employee: "" },
      "NEEDS_INFO",
    ),
  ];
  if (id === ids[0]) {
    const limit = Number(val("maxDays")),
      gate = Number(val("approvalAbove"));
    testCases.push(
      example("Too long", { days: limit + 1 }, "REJECTED"),
      example("Unavailable", { days: 1, available: false }, "REJECTED"),
      example(
        "At maximum",
        { days: limit },
        limit > gate ? "MANAGER_REVIEW" : "READY",
      ),
      example("First day", { days: 1 }, gate < 1 ? "MANAGER_REVIEW" : "READY"),
    );
    if (gate > 0)
      testCases.push(example("At threshold", { days: gate }, "READY"));
    if (gate < limit)
      testCases.push(
        example("Above threshold", { days: gate + 1 }, "MANAGER_REVIEW"),
      );
  } else if (id === ids[1])
    testCases.push(
      example("Hardware", {}, String(val("hardware"))),
      example("Payroll", { category: "payroll" }, String(val("payroll"))),
      example("Unrecognized", { category: "other" }, "ESCALATE"),
      example("Urgent", { urgent: true }, "LEAD_REVIEW"),
    );
  else
    testCases.push(
      example("Unsigned", { signed: false }, "REJECTED"),
      example("Contractor", {}, "HR_REVIEW"),
      example(
        "Employee",
        { contractor: false },
        String(val("checklist")).toUpperCase(),
      ),
    );
  return schema.parse({
    schemaVersion: 2,
    id,
    version,
    source: {
      id: doc.id,
      title: doc.title,
      owner: doc.owner,
      version: doc.version,
    },
    inputs: spec.inputs,
    rules,
    approvalGates: [{ role: spec.role, rule: spec.gate }],
    allowedTools: [spec.tool],
    escalationConditions: spec.outputs.filter(
      (o) => o.endsWith("_REVIEW") || ["ESCALATE", "NEEDS_INFO"].includes(o),
    ),
    expectedOutputs: spec.outputs,
    testCases,
  });
}
type RuleValue = z.infer<typeof scalar>;
export function validate(candidate: unknown, doc: Doc, version: number) {
  const parsed = schema.parse(candidate);
  check(
    isDeepStrictEqual(parsed, canonical(doc, version)),
    "Draft differs from authorized source or trusted contract.",
  );
  return parsed;
}
// Only these pure functions can produce a tool payload. No generated function names are invoked.
function preview(id: Id, outcome: string, x: Input) {
  const tool = registry[id].tool;
  switch (id) {
    case "equipment-loan":
      return outcome === "READY"
        ? {
            tool,
            decision: outcome,
            payload: {
              borrower: x.employee,
              asset: x.asset,
              durationDays: x.days,
            },
          }
        : null;
    case "internal-routing":
      return ["IT", "People", "Finance"].includes(outcome)
        ? {
            tool,
            decision: outcome,
            payload: {
              queue: outcome,
              requestedBy: x.requester,
              subject: x.category,
              priority: x.urgent ? "urgent" : "normal",
            },
          }
        : null;
    case "employee-onboarding":
      return ["STANDARD", "REMOTE"].includes(outcome)
        ? {
            tool,
            decision: outcome,
            payload: {
              employee: x.employee,
              department: x.department,
              checklist: outcome.toLowerCase(),
            },
          }
        : null;
  }
}
export function simulate(
  skill: Skill,
  doc: Doc,
  tool: string,
  input: Input,
  reviewed = false,
) {
  const s = validate(skill, doc, skill.version);
  check(
    registry[s.id].tool === tool && s.allowedTools.includes(tool),
    "Tool denied.",
  );
  check(
    Object.keys(input).every((k) => Object.hasOwn(s.inputs, k)),
    "Unknown input. Approval is reviewer-only.",
  );
  const r = Object.fromEntries(s.rules.map((x) => [x.key, x]));
  function result(outcome: string, reason: string, ...keys: string[]) {
    return {
      outcome,
      reason,
      citations: keys.map((k) => r[k].citation),
      externalActions: 0,
      preview: preview(s.id, outcome, input),
    };
  }
  if (
    Object.entries(s.inputs).some(([k, t]) =>
      t === "integer"
        ? !Number.isSafeInteger(input[k])
        : typeof input[k] !== t || (t === "string" && !String(input[k]).trim()),
    )
  )
    return result(
      "NEEDS_INFO",
      "Supply every required field with its declared type.",
      "required",
    );
  if (s.id === ids[0]) {
    const v1 = legacy.approve(legacy.compile(doc.text, s.version));
    const decision = legacy.simulate(v1, { ...input, approved: reviewed });
    return result(
      decision.outcome,
      decision.reason,
      ...s.rules
        .filter((x) =>
          decision.source.some(
            (c: { line: number }) => c.line === x.citation.line,
          ),
        )
        .map((x) => x.key),
    );
  }
  if (s.id === ids[1]) {
    const category = String(input.category).trim().toLowerCase();
    if (category !== "hardware" && category !== "payroll")
      return result(
        "ESCALATE",
        "Unknown category. Refer to service desk.",
        "unknown",
      );
    if (input.urgent && !reviewed)
      return result(
        "LEAD_REVIEW",
        "Urgent request requires lead approval.",
        "urgent",
      );
    return result(
      String(r[category].value),
      "Queue preview only.",
      category,
      ...(input.urgent ? ["urgent"] : []),
    );
  }
  if (!input.signed)
    return result("REJECTED", "Contract is unsigned.", "signed");
  if (input.contractor && !reviewed)
    return result(
      "HR_REVIEW",
      "Contractor requires HR approval.",
      "contractor",
    );
  return result(
    String(r.checklist.value).toUpperCase(),
    "Checklist preview only.",
    "signed",
    "contractor",
    "checklist",
  );
}
export function evaluate(s: Skill, d: Doc, extra: Case[] = []) {
  return [...s.testCases, ...extra].map(({ name, input, expected }) => {
    const actual = simulate(
      s,
      d,
      s.allowedTools[0],
      structuredClone(input),
    ).outcome;
    return { name, expected, actual, pass: actual === expected };
  });
}
