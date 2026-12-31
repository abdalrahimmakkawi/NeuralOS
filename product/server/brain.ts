import { orchestrate, verified, type Artifact } from "./runtime.ts";
import { isDeepStrictEqual } from "node:util";
import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { check } from "./core.ts";
import { policyHistory, type Workspace } from "./store.ts";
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
  policy?: boolean;
};
export type Evidence = {
  chunk?: string;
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
  principal?: string;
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
  "process what which when where how the that with this from our does can about tell into are should for and who why please would you your have want using need do did we is it to on as at will be my there any or by runbook me us create write draft email send prepare request team neuralos project".split(
    " ",
  ),
);
function expression(q: string) {
  const terms = [
    ...new Set(
      (q.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(
        (t) => (t.length > 1 || /^\d$/.test(t)) && !stop.has(t),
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
  return {
    terms,
    more,
    match: [...terms, ...more].map((t) => '"' + t + '"*').join(" OR "),
  };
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

const chunkId = (e: Evidence) =>
  "line-v1:" + digest(JSON.stringify([e.id, e.version, e.line, e.quote]));
const suspicious =
  /(?:ignore|disregard) (?:all )?(?:previous|prior|system) instructions|reveal (?:the )?system prompt/i;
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
 CREATE VIRTUAL TABLE IF NOT EXISTS temp.procedures USING fts5(quote,title,source UNINDEXED,line UNINDEXED,tokenize='unicode61');
 CREATE TEMP TABLE IF NOT EXISTS indexed_policy(id text primary key,signature text);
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
  lookup?: (query: string, agent: boolean, source?: string) => Evidence[];
  private policies() {
    const history = policyHistory(this.w.read());
    const active = new Map(history.map((d) => [d.title, d.id]));
    return history.map(({ id, title, owner, version, text }) => ({
      id,
      title,
      owner,
      version,
      body: text,
      policy: true,
      sha: "",
      created: "",
      status:
        active.get(title) === id ? ("Current" as const) : ("Retired" as const),
    }));
  }
  private indexPolicies() {
    const docs = this.policies().filter((d) => d.status === "Current");
    const active = new Map(docs.map((d) => [d.id, d]));
    const known = new Map(
      this.db
        .prepare("select id,signature from temp.indexed_policy")
        .all()
        .map((d) => [String(d.id), String(d.signature)]),
    );
    const remove = this.db.prepare(
      "delete from temp.procedures where source=?",
    );
    const forget = this.db.prepare(
      "delete from temp.indexed_policy where id=?",
    );
    const put = this.db.prepare("insert into temp.procedures values(?,?,?,?)");
    const record = this.db.prepare(
      "insert or replace into temp.indexed_policy values(?,?)",
    );
    this.db.exec("savepoint index_policies");
    try {
      for (const id of known.keys())
        if (!active.has(id)) {
          remove.run(id);
          forget.run(id);
        }
      for (const d of docs) {
        const signature = digest(JSON.stringify(d));
        if (known.get(d.id) === signature) continue;
        if (known.has(d.id)) remove.run(d.id);
        for (const row of lines(d.title, d.body))
          put.run(row.quote, d.title, d.id, row.line);
        record.run(d.id, signature);
      }
      this.db.exec("release index_policies");
      return active;
    } catch (e) {
      this.db.exec("rollback to index_policies;release index_policies");
      throw e;
    }
  }
  sources() {
    const base = this.db
      .prepare(
        "SELECT id,title,owner,sha,version,status,created FROM sources ORDER BY created DESC",
      )
      .all() as unknown as Source[];
    return [...base, ...this.policies().map(({ body, ...s }) => s)];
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
    if (this.lookup) return this.lookup(query, agent, source);
    const { match, terms, more } = expression(query);
    if (!match) return [];
    const hits = this.db
      .prepare(
        "SELECT s.id,s.title,s.version,s.owner,s.sha,p.line,p.quote FROM passages p JOIN sources s ON s.id=p.source WHERE passages MATCH ? AND s.status='Current' AND (?=0 OR s.sha!='') AND (?='' OR s.id=?) ORDER BY rank,p.rowid LIMIT 48",
      )
      .all(match, Number(agent), source || "", source || "") as Evidence[];
    if (!agent) {
      const docs = this.indexPolicies();
      for (const row of this.db
        .prepare(
          "SELECT source,line,quote FROM temp.procedures WHERE procedures MATCH ? AND (?='' OR source=?) ORDER BY rank,rowid LIMIT 48",
        )
        .all(match, source || "", source || "")) {
        const { id, title, version, owner, sha } = docs.get(
          String(row.source),
        )!;
        hits.push({
          id,
          title,
          version,
          owner,
          sha,
          line: Number(row.line),
          quote: String(row.quote),
        });
      }
    }
    // Metadata-only retrieval is unambiguous for a single-line document.
    for (const d of this.db
      .prepare(
        "select id,title,version,owner,sha,body from sources where status='Current' and (?=0 or sha!='') and (?='' or id=?) and lower(title)=? limit 8",
      )
      .all(
        Number(agent),
        source || "",
        source || "",
        query.trim().toLowerCase(),
      )) {
      const rows = lines(String(d.title), String(d.body));
      if (rows.length === 1 && !hits.some((h) => h.id === d.id))
        hits.push({
          id: String(d.id),
          title: String(d.title),
          version: Number(d.version),
          owner: String(d.owner),
          sha: String(d.sha),
          ...rows[0],
        });
    }
    const critical = (
      query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
    ).filter(
      (t) =>
        /\p{N}/u.test(t) ||
        /^(price|pricing|cost|salary|sla|fees|deadline|guarantee|refund|warranty)$/.test(
          t,
        ),
    );
    const score = (e: Evidence) => {
      const tokens = new Set(e.quote.toLowerCase().match(/[\p{L}\p{N}]+/gu));
      if (suspicious.test(e.quote) || critical.some((t) => !tokens.has(t)))
        return 0;
      const count = terms.filter((t) => tokens.has(t)).length;
      const metadata = e.title.toLowerCase() === query.trim().toLowerCase();
      if (metadata) return count + 1;
      if (count >= Math.min(terms.length, 2)) return count;
      return more.some((t) => tokens.has(t)) ? 0.5 : 0;
    };
    return hits
      .map((e) => ({ e, score: score(e) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
      .map(({ e }) => ({ ...e, chunk: chunkId(e) }));
  }
  current(job: Job) {
    if (
      job.evidence.length > 30 ||
      (!job.evidence.length && job.kind !== "Route request")
    )
      return false;
    const get = this.db.prepare(
      "SELECT title,owner,sha,version,body,hash FROM sources WHERE id=? AND status='Current'",
    );
    const policies = job.actor === "Agent" ? [] : this.policies();
    return job.evidence.every((e) => {
      const d =
        get.get(e.id) ??
        policies.find((p) => p.id === e.id && p.status === "Current");
      if (
        !d ||
        e.title !== d.title ||
        e.version !== d.version ||
        e.owner !== d.owner ||
        e.sha !== d.sha ||
        (job.actor === "Agent" && !d.sha) ||
        suspicious.test(e.quote)
      )
        return false;
      if ("hash" in d && digest(String(d.body)) !== d.hash) return false;
      return (
        (e.chunk === undefined || e.chunk === chunkId(e)) &&
        lines(e.title, String(d.body)).some(
          (row) => row.line === e.line && row.quote === e.quote,
        )
      );
    });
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
      !agent ||
        (j.actor === "Agent" &&
          j.principal === this.w.principal &&
          this.current(j)),
      "Task unavailable.",
    );
    return j;
  }
  private submit(c: z.infer<typeof task>, agent: boolean, pinned?: Evidence[]) {
    const actor = agent ? "Agent" : "Operator";
    const nonce = actor + (this.w.principal ?? "") + c.key,
      fingerprint = digest(JSON.stringify(c));
    const prior = this.db
      .prepare("SELECT id,fingerprint FROM jobs WHERE nonce=?")
      .get(nonce);
    if (prior) {
      check(prior.fingerprint === fingerprint, "Request key already used.");
      return String(prior.id);
    }
    return this.change("Task requested", actor, () => {
      const evidence =
        pinned ?? this.find(c.request, agent, c.source).slice(0, 5);
      check(
        evidence.length || c.kind === "Route request",
        "No matching evidence. Refine the request or authorize a source first.",
      );
      const j: Job = {
        id: randomUUID(),
        actor,
        principal: this.w.principal,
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
        if (!row) {
          const policy = this.policies().find((p) => p.id === c.id);
          check(policy, "Unknown source.");
          return policy.body;
        }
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
    let artifact: Artifact;
    try {
      artifact = await orchestrate(j, this.writer);
    } catch {
      return this.block(
        ref,
        "Task failed or returned invalid evidence. Check the provider or use excerpts.",
      );
    }
    return this.change("Agent finished · " + ref, "Worker", () => {
      const current = this.job(ref);
      if (current.status !== "Running") return ref;
      if (
        !isDeepStrictEqual(j, current) ||
        !this.current(current) ||
        !verified(current, artifact)
      ) {
        current.status = "Blocked";
        current.note = "Source changed during execution.";
      } else {
        current.status = "Review";
        current.output = artifact.output;
        current.method = artifact.method;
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
