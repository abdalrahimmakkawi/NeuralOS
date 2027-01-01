import { z } from "zod";
import type { Job } from "./brain.ts";
import { check } from "./core.ts";
import { model, type Writer } from "./local.ts";

type Plan = { tool: "route" } | { tool: "excerpt" | "draft"; refs: number[] };
const selection = z.array(z.number().int().positive()).min(1).max(5);

// Only the released job chooses the tool. Model output can select indices,
// never a tool, a recipient, an approval or action text.
async function plan(j: Job, writer: Writer): Promise<Plan> {
  if (j.kind === "Route request") return { tool: "route" };
  const quotes = j.evidence.slice(0, 5).map((e) => e.quote.slice(0, 380));
  const refs = j.useModel
    ? selection.parse((await writer(j.kind, j.request, quotes)).sources)
    : quotes.map((_, i) => i + 1);
  check(
    refs.length > 0 &&
      new Set(refs).size === refs.length &&
      refs.every((i) => i <= quotes.length),
    "Invalid evidence selection.",
  );
  return { tool: j.kind === "Email draft" ? "draft" : "excerpt", refs };
}
function render(j: Job, p: Plan) {
  if (p.tool === "route") {
    check(j.kind === "Route request", "Routing denied.");
    return "Assigned to " + j.team + "\n\n" + j.request;
  }
  check(
    (p.tool === "draft" && j.kind === "Email draft") ||
      (p.tool === "excerpt" && j.kind === "Research brief"),
    "Tool denied.",
  );
  const citations = p.refs
    .map((i) => {
      const e = j.evidence[i - 1];
      return "[" + i + "] " + e.title + " L" + e.line + " — " + e.quote;
    })
    .join("\n");
  const body = j.request + "\n\n" + citations;
  return p.tool === "draft"
    ? "Hi team,\n\nPlease review the following request.\n\n" +
        body +
        "\n\nThanks"
    : body;
}
export type Artifact = { plan: Plan; output: string; method: string };
export async function orchestrate(j: Job, writer: Writer): Promise<Artifact> {
  check(
    j.status === "Running" && j.request.length <= 450,
    "Task not released.",
  );
  const p = await plan(j, writer);
  return {
    plan: p,
    output: render(j, p),
    method:
      p.tool === "route"
        ? "Local routing rules"
        : j.useModel
          ? model + " · evidence selection"
          : "Exact excerpts",
  };
}
export function verified(j: Job, a: Artifact) {
  return a.output.length <= 16000 && a.output === render(j, a.plan);
}
