import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { check } from "./core.ts";
import type { Workspace } from "./store.ts";
import { base, repo, checkout, upstream, type Snapshot } from "./repository.ts";
import { localWriter, available, model, type Writer } from "./local.ts";

const name = z
  .string()
  .trim()
  .min(1)
  .max(140)
  .regex(/^[^\p{Cc}]+$/u);
const id = z.string().uuid();
const file = z.strictObject({
  title: name,
  owner: name,
  text: z
    .string()
    .max(200000)
    .refine((t) => !!t.trim() && !t.includes("\0")),
});
export const teams = [
  "Engineering",
  "Operations",
  "People",
  "Finance",
  "Marketing",
  "Triage",
] as const;
export const kinds = [
  "Research brief",
  "Email draft",
  "Route request",
] as const;
const task = z.strictObject({
  action: z.literal("submit"),
  key: id,
  request: z.string().trim().min(4).max(450),
  kind: z.enum(kinds),
  team: z.enum([...teams, "Auto"]),
  source: id.optional(),
  useModel: z.boolean(),
});
const search = z.strictObject({
  action: z.literal("search"),
  query: z.string().trim().min(2).max(450),
  source: id.optional(),
});
const command = z.discriminatedUnion("action", [
  task,
  search,
  z.strictObject({ action: z.literal("sync") }),
  z.strictObject({ action: z.literal("auditRepo") }),
  z.strictObject({ action: z.literal("remember"), id }),
  z.strictObject({ action: z.literal("import"), file }),
  z.strictObject({ action: z.enum(["approve", "withdraw"]), id }),
  z.strictObject({ action: z.enum(["release", "cancel", "run"]), id }),
  z.strictObject({
    action: z.literal("verify"),
    id,
    note: z.string().trim().min(1).max(1500),
  }),
  z.strictObject({ action: z.literal("source"), id }),
]);
export type BrainCommand = z.infer<typeof command>;
export type Source = {
  id: string;
  title: string;
  owner: string;
  sha: string;
  version: number;
  status: "Current" | "Pending" | "Retired";
  created: string;
};
export type Evidence = {
  id: string;
  title: string;
  version: number;
  owner: string;
  sha: string;
  line: number;
  quote: string;
};
export type Job = {
  id: string;
  actor: "Operator" | "Agent";
  created: string;
  request: string;
  kind: (typeof kinds)[number];
  team: (typeof teams)[number];
  status:
    | "Requested"
    | "Ready"
    | "Running"
    | "Review"
    | "Verified"
    | "Cancelled"
    | "Blocked";
  evidence: Evidence[];
  useModel: boolean;
  output?: string;
  method?: string;
  note?: string;
  finished?: string;
};
export type Board = {
  preview?: boolean;
  sources: Source[];
  jobs: Job[];
  model: string | null;
};
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const now = () => new Date().toISOString();
function route(q: string): Job["team"] {
  const rules: [Job["team"], RegExp][] = [
    ["Finance", /payroll|invoice|reimburs|billing|budget/i],
    ["People", /onboarding|hiring|employee|leave request/i],
    ["Marketing", /campaign|marketing|copywriting|brand/i],
    [
      "Engineering",
      /build|deploy|vite|code|repo|app|bug|install|server|test|react|github|dependency|dependencies/i,
    ],
    ["Operations", /equipment|loan|office|asset|procurement|operations/i],
  ];
  const hits = rules.filter(([, re]) => re.test(q));
  return hits.length === 1 ? hits[0][0] : "Triage";
}
const stop = new Set(
  "what which when where how the that with this from our does can about tell into are should for and who why please would you your have want using need do did we is it to on as at will be my there any or by runbook me us create write draft email send prepare request team neuralos project".split(
    " ",
  ),
);
function expression(q: string) {
  const terms = [
    ...new Set(
      (q.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(
        (t) => t.length > 1 && !stop.has(t),
      ),
    ),
  ].slice(0, 18);
  const more: string[] = [];
  if (
    terms.some((t) =>
      ["setup", "start", "launch", "installation", "locally"].includes(t),
    )
  )
    more.push("npm", "install", "dev");
  if (
    terms.some((t) =>
      ["stack", "framework", "libraries", "frontend"].includes(t),
    )
  )
    more.push("dependencies", "react", "vite");
  if (terms.includes("compile")) more.push("compiling", "compilation");
  return [...terms, ...more].map((t) => '"' + t + '"*').join(" OR ");
}
export function lines(title: string, text: string) {
  const rows = text.split(/\r?\n/);
  let example = false;
  return rows.flatMap((quote, i) => {
    if (title === "src/App.tsx") {
      if (quote.includes("const sandboxModules")) example = true;
      if (quote.includes("const triggerCompilation")) example = false;
      if (example || /rawInput:|agentOutput:|sandboxModules\[/.test(quote))
        return [];
    }
    if (!quote.trim() || quote.length > 2500 || !/[\p{L}\p{N}]/u.test(quote))
      return [];
    return [{ line: i + 1, quote }];
  });
}

export class Brain {
  w: Workspace;
  writer: Writer;
  constructor(w: Workspace, writer: Writer = localWriter) {
    this.w = w;
    this.writer = writer;
    w.db.exec(`
 CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY,title TEXT,owner TEXT,sha TEXT,version INTEGER,status TEXT,created TEXT,body TEXT,hash TEXT,stream TEXT,UNIQUE(stream,version));
 CREATE UNIQUE INDEX IF NOT EXISTS current_source ON sources(stream) WHERE status='Current';
 CREATE VIRTUAL TABLE IF NOT EXISTS passages USING fts5(quote,source UNINDEXED,line UNINDEXED,tokenize='unicode61');
 CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, nonce TEXT UNIQUE, fingerprint TEXT, body TEXT);
 CREATE TABLE IF NOT EXISTS brain_meta(key TEXT PRIMARY KEY,value TEXT);
 `);
  }
  get db() {
    return this.w.db;
  }
  private change<T>(event: string, actor: string, fn: () => T) {
    return this.w.write((s) => {
      const result = fn();
      s.audit.push({
        event,
        actor,
        object: typeof result === "string" ? result : "Company Brain",
        time: now(),
      });
      return result;
    });
  }
  private insert(doc: z.infer<typeof file>, sha: string, activate: boolean) {
    const { title, owner, text } = file.parse(doc);
    const stream = (sha ? "repo:" : "private:") + title.toLowerCase();
    const previous = this.db
      .prepare(
        "SELECT * FROM sources WHERE stream=? ORDER BY version DESC LIMIT 1",
      )
      .get(stream);
    const hash = digest(text);
    if (previous?.hash === hash && previous.status !== "Retired") return null;
    const ref = randomUUID();
    this.db
      .prepare("INSERT INTO sources VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run(
        ref,
        title,
        owner,
        sha,
        Number(previous?.version || 0) + 1,
        activate ? "Current" : "Pending",
        now(),
        text,
        hash,
        stream,
      );
    const put = this.db.prepare(
      "INSERT INTO passages(quote,source,line) VALUES(?,?,?)",
    );
    const rows = lines(title, text);
    check(
      rows.length > 0 && rows.length <= 12000,
      "No indexable text or too many lines.",
    );
    for (const row of rows) put.run(row.quote, ref, row.line);
    return ref;
  }
  sync(snapshot: Snapshot, initial = false) {
    return this.change(
      "Repository indexed · " + snapshot.sha.slice(0, 8),
      "Repository reader",
      () => {
        let added = 0;
        for (const f of snapshot.files) {
          if (
            this.insert(
              { ...f, owner: repo },
              snapshot.sha,
              initial && snapshot.sha === base,
            )
          )
            added++;
        }
        this.db
          .prepare("INSERT OR REPLACE INTO brain_meta VALUES('head',?)")
          .run(snapshot.sha);
        return added;
      },
    );
  }
  bootstrap() {
    if (!this.db.prepare("SELECT 1 FROM brain_meta WHERE key='head'").get())
      this.sync(checkout(), true);
  }
  sources() {
    return this.db
      .prepare(
        "SELECT id,title,owner,sha,version,status,created FROM sources ORDER BY created DESC",
      )
      .all() as Source[];
  }
  jobs() {
    return this.db
      .prepare("SELECT body FROM jobs ORDER BY rowid DESC")
      .all()
      .map((r) => JSON.parse(String(r.body)) as Job);
  }
  async board(): Promise<Board> {
    return {
      sources: this.sources(),
      jobs: this.jobs(),
      model: (await available()) ? model : null,
    };
  }
  find(query: string, agent = false, source?: string) {
    const match = expression(query);
    if (!match) return [];
    const hits = this.db
      .prepare(
        `SELECT s.id,s.title,s.version,s.owner,s.sha,p.line,p.quote FROM passages p JOIN sources s ON s.id=p.source
 WHERE passages MATCH ? AND s.status='Current' AND (?=0 OR s.sha!='') AND (?='' OR s.id=?) ORDER BY rank,p.rowid LIMIT 8`,
      )
      .all(match, Number(agent), source || "", source || "") as Evidence[];
    const terms = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    const anchors = terms.filter((t) =>
      [
        "price",
        "pricing",
        "cost",
        "salary",
        "sla",
        "fees",
        "deadline",
        "guarantee",
        "refund",
      ].includes(t),
    );
    if (
      anchors.some(
        (word) => !hits.some((h) => h.quote.toLowerCase().includes(word)),
      )
    )
      return [];
    const score = (h: Evidence) =>
      new Set(
        terms.filter(
          (t) =>
            !stop.has(t) && t.length > 1 && h.quote.toLowerCase().includes(t),
        ),
      ).size;
    const strong = hits.filter((h) => score(h) >= 2);
    return strong.length >= 2 ? strong : hits;
  }
  private current(job: Job) {
    return job.evidence.every((e) =>
      this.db
        .prepare("SELECT 1 FROM sources WHERE id=? AND status='Current'")
        .get(e.id),
    );
  }
  private save(j: Job) {
    this.db
      .prepare("UPDATE jobs SET body=? WHERE id=?")
      .run(JSON.stringify(j), j.id);
    return j.id;
  }
  job(id: string, agent = false) {
    const row = this.db.prepare("SELECT body FROM jobs WHERE id=?").get(id);
    check(row, "Unknown task.");
    const j = JSON.parse(String(row.body)) as Job;
    check(
      !agent || (j.actor === "Agent" && this.current(j)),
      "Task unavailable.",
    );
    return j;
  }
  private submit(c: z.infer<typeof task>, agent: boolean, pinned?: Evidence[]) {
    const actor = agent ? "Agent" : "Operator";
    const nonce = actor + c.key,
      fingerprint = digest(JSON.stringify(c));
    return this.change("Task requested", actor, () => {
      const prior = this.db
        .prepare("SELECT id,fingerprint FROM jobs WHERE nonce=?")
        .get(nonce);
      if (prior) {
        check(prior.fingerprint === fingerprint, "Request key already used.");
        return String(prior.id);
      }
      const evidence =
        pinned ?? this.find(c.request, agent, c.source).slice(0, 5);
      check(
        evidence.length || c.kind === "Route request",
        "No matching evidence. Refine the request or authorize a source first.",
      );
      const j: Job = {
        id: randomUUID(),
        actor,
        created: now(),
        kind: c.kind,
        request: c.request,
        team: c.team === "Auto" ? route(c.request) : c.team,
        status: "Requested",
        evidence,
        useModel: c.useModel,
      };
      this.db
        .prepare("INSERT INTO jobs VALUES(?,?,?,?)")
        .run(j.id, nonce, fingerprint, JSON.stringify(j));
      return j.id;
    });
  }
  // Only propose work. Every release still requires a reviewer.
  auditRepo() {
    const docs = this.sources().filter((s) => s.status === "Current" && s.sha);
    const scan = (title: string) => {
      const doc = docs.find((d) => d.title === title);
      check(doc, "Approve repository files before review.");
      const text = String(
        this.db.prepare("SELECT body FROM sources WHERE id=?").get(doc.id)!
          .body,
      );
      const cite = (pattern: RegExp): Evidence[] =>
        lines(title, text)
          .filter((l) => pattern.test(l.quote))
          .slice(0, 6)
          .map((l) => ({
            id: doc.id,
            owner: doc.owner,
            sha: doc.sha,
            version: doc.version,
            title,
            line: l.line,
            quote: l.quote,
          }));
      return { text, cite };
    };
    const pkg = scan("package.json"),
      readme = scan("README.md"),
      app = scan("src/App.tsx"),
      html = scan("index.html");
    const found: string[] = [];
    const add = (
      request: string,
      kind: Job["kind"],
      team: Job["team"],
      evidence: Evidence[],
    ) => {
      if (!evidence.length) return;
      const key = digest(request + JSON.stringify(evidence));
      found.push(
        this.submit(
          { action: "submit", key, request, kind, team, useModel: false },
          true,
          evidence,
        ),
      );
    };
    const scripts = JSON.parse(pkg.text).scripts;
    if (scripts && !Object.hasOwn(scripts, "test"))
      add(
        "Review test coverage. The root marketing package has no test script. Plan a smoke test for the landing page.",
        "Route request",
        "Engineering",
        pkg.cite(/"(scripts|build|dev|preview|lint|clean)":/),
      );
    if (!/GEMINI_API_KEY|@google\/genai/.test(app.text))
      add(
        "Confirm whether the marketing page needs the Gemini key in the setup guide. The main React component does not reference it.",
        "Email draft",
        "Engineering",
        readme.cite(/GEMINI_API_KEY/),
      );
    if (/triggerCompilation/.test(app.text) && /setTimeout/.test(app.text))
      add(
        "Document the timed compilation demo and distinguish it from the governed compiler before describing it to customers.",
        "Research brief",
        "Marketing",
        app.cite(/triggerCompilation|setIsCompiling|850/),
      );
    add(
      "Check the public browser title against the NeuralOS brand before the next release.",
      "Route request",
      "Marketing",
      html.cite(/<title>My Google AI Studio App<\/title>/),
    );
    return found;
  }
  async dispatch(raw: unknown, agent = false) {
    const c = command.parse(raw);
    check(
      !agent || ["submit", "search", "run"].includes(c.action),
      "Reviewer access required.",
    );
    const actor = agent ? "Agent" : "Operator";
    switch (c.action) {
      case "sync":
        return this.sync(await upstream());
      case "auditRepo":
        return this.auditRepo();
      case "remember": {
        const j = this.job(c.id);
        check(
          j.status === "Verified" && j.note && this.current(j),
          "Verify a current result before recording a lesson.",
        );
        const text = [
          j.request,
          j.note,
          "Task " + j.id,
          ...j.evidence.map(
            (e) => e.title + " v" + e.version + " L" + e.line + " " + e.sha,
          ),
        ].join("\n");
        return this.change("Lesson proposed", actor, () => {
          const ref = this.insert(
            { title: "Decision " + j.id, owner: j.team, text },
            "",
            false,
          );
          check(ref, "Lesson already proposed.");
          return ref;
        });
      }
      case "search":
        return this.find(c.query, agent, c.source);
      case "submit":
        return this.submit(c, agent);
      case "source": {
        const row = this.db
          .prepare("SELECT body FROM sources WHERE id=?")
          .get(c.id);
        check(row, "Unknown source.");
        return String(row.body);
      }
      case "import":
        return this.change("Document imported", actor, () => {
          const ref = this.insert(c.file, "", false);
          check(ref, "Identical version already exists.");
          return ref;
        });
      case "approve":
      case "withdraw":
        return this.change("Source · " + c.action, actor, () => {
          const s = this.db
            .prepare("SELECT * FROM sources WHERE id=?")
            .get(c.id);
          check(s && s.status !== "Retired", "Inactive source.");
          if (c.action === "approve") {
            check(
              s.status === "Pending" &&
                !this.db
                  .prepare(
                    "SELECT 1 FROM sources WHERE stream=? AND version>? AND status!='Retired'",
                  )
                  .get(s.stream, s.version),
              "Select the newest pending version.",
            );
            this.db
              .prepare(
                "UPDATE sources SET status='Retired' WHERE stream=? AND version<?",
              )
              .run(s.stream, s.version);
          }
          this.db
            .prepare("UPDATE sources SET status=? WHERE id=?")
            .run(c.action === "approve" ? "Current" : "Retired", c.id);
          return c.id;
        });
      case "run":
        return this.execute(c.id, agent);
      case "cancel":
      case "release":
      case "verify":
        return this.change("Task · " + c.action, actor, () => {
          const j = this.job(c.id);
          if (c.action === "cancel") {
            check(
              !["Verified", "Cancelled"].includes(j.status),
              "Task already closed.",
            );
            j.status = "Cancelled";
          } else if (c.action === "release") {
            check(
              j.status === "Requested" && this.current(j),
              "Task already released or source changed.",
            );
            j.status = "Ready";
          } else {
            check(
              j.status === "Review" && this.current(j),
              "Task must be current and awaiting verification.",
            );
            j.status = "Verified";
            j.note = "note" in c ? c.note : undefined;
          }
          return this.save(j);
        });
    }
  }
  async execute(ref: string, agent = false) {
    const j = this.change("Agent started · " + ref, "Worker", () => {
      const job = this.job(ref, agent);
      check(
        job.status === "Ready" && this.current(job),
        "Task has not been released or the evidence changed.",
      );
      job.status = "Running";
      this.save(job);
      return job;
    });
    let output = "",
      method = "Local routing rules";
    try {
      if (j.kind === "Route request")
        output = "Assigned to " + j.team + "\n\n" + j.request;
      else {
        const quotes = j.evidence.map((e) => e.quote.trim().slice(0, 380));
        if (j.useModel) {
          const answer = await this.writer(j.kind, j.request, quotes);
          check(
            answer.sources.length > 0 &&
              answer.sources.every(
                (i) => Number.isInteger(i) && i > 0 && i <= quotes.length,
              ),
            "Invalid source reference.",
          );
          const refs = [...new Set(answer.sources)].sort(
            (a, b) =>
              j.evidence[a - 1].title.localeCompare(j.evidence[b - 1].title) ||
              j.evidence[a - 1].line - j.evidence[b - 1].line,
          );
          const selected = refs
            .map(
              (i) =>
                "[" +
                i +
                "] " +
                j.evidence[i - 1].title +
                " L" +
                j.evidence[i - 1].line +
                " — " +
                j.evidence[i - 1].quote.trim(),
            )
            .join("\n");
          output =
            j.kind === "Email draft"
              ? "Hi team,\n\nI pulled the relevant source lines for this request.\n\n" +
                j.request +
                "\n\n" +
                selected +
                "\n\nPlease review these details and flag anything that needs updating.\n\nThanks"
              : j.request + "\n\n" + selected;
          method = model + " · evidence selection";
        } else {
          const extract = quotes
            .map((s, i) => "[" + (i + 1) + "] " + s)
            .join("\n");
          output =
            j.kind === "Email draft"
              ? "Hi team,\n\nPlease review the following request.\n\n" +
                j.request +
                "\n\nRelevant source excerpts\n" +
                extract +
                "\n\nThanks"
              : j.request + "\n\n" + extract;
          method = "Exact excerpts";
        }
      }
    } catch {
      return this.block(
        ref,
        "Local model failed or returned invalid evidence. Check Ollama or use excerpts.",
      );
    }
    return this.change("Agent finished · " + ref, "Worker", () => {
      const current = this.job(ref);
      if (current.status !== "Running") return ref;
      if (!this.current(current)) {
        current.status = "Blocked";
        current.note = "Source changed during execution.";
      } else {
        current.status = "Review";
        current.output = output;
        current.method = method;
        current.finished = now();
      }
      return this.save(current);
    });
  }
  private block(ref: string, note: string) {
    return this.change("Task interrupted", "Worker", () => {
      const j = this.job(ref);
      if (["Running", "Ready"].includes(j.status)) {
        j.status = "Blocked";
        j.note = note;
        this.save(j);
      }
      return ref;
    });
  }
  start() {
    for (const j of this.jobs())
      if (j.status === "Running")
        this.block(j.id, "Interrupted. Review and submit again.");
    let busy = false;
    const timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const j = this.jobs()
          .reverse()
          .find((x) => x.status === "Ready");
        if (j) {
          if (!this.current(j)) this.block(j.id, "Evidence changed.");
          else await this.execute(j.id);
        }
      } catch {
        console.error("Worker could not process the queue.");
      } finally {
        busy = false;
      }
    }, 900);
    timer.unref();
    return () => clearInterval(timer);
  }
}
