import { useState, useEffect, useRef, type ReactNode } from "react";
import { Brand, NeuralMark } from "./brand.tsx";
import { Intelligence } from "./brain.tsx";
import { Library, ListChecks, FileCode } from "lucide-react";
import { auth, Account, type Access } from "./account.tsx";
import { createRoot } from "react-dom/client";
import {
  Layers,
  Play,
  FileText,
  Plus,
  Search,
  ChevronRight,
  ArrowRight,
  BookOpen,
  FlaskConical,
  History,
  ScrollText,
  Check,
  GitPullRequest,
  Monitor,
  ShieldCheck,
  X,
  RefreshCw,
  PanelLeft,
  Network,
  Workflow,
  Box,
  UserPlus,
} from "lucide-react";
import { compareSource, policyHistory } from "../server/impact.ts";
import type { Command, State } from "../server/store.ts";
import type { Doc, Input, Id } from "../server/core.ts";
import "./style.css";
type Revision = State["revisions"][number];
type Run = State["runs"][number];
type Data = State & { mode: string; managed?: string };
const pages = [
  "Policy sources",
  "Skill registry",
  "Draft review",
  "Simulation",
  "Evaluations",
  "Version history",
  "Audit log",
  "Company Brain",
  "Source library",
  "Agent tasks",
];
const icons = [
  FileCode,
  Layers,
  GitPullRequest,
  Play,
  FlaskConical,
  History,
  ScrollText,
  NeuralMark,
  Library,
  ListChecks,
];
const names = {
  "equipment-loan": "Equipment loan",
  "internal-routing": "Internal routing",
  "employee-onboarding": "Employee onboarding",
};
const examples: Record<Id, Input> = {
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
const localToken = auth
  ? ""
  : location.hash.slice(1) || sessionStorage.getItem("reviewer") || "";
if (!auth) {
  sessionStorage.setItem("reviewer", localToken);
  history.replaceState(null, "", "/");
}
async function request(token: string, wid: string, c?: Command) {
  const resp = await fetch(c ? "/api/commands" : "/api/state", {
    method: c ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      "X-Workspace": wid,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(c),
  });
  const data = await resp.json();
  if (!resp.ok) throw Error(data.error);
  return data;
}
const key = (r: Revision) => r.skill.id + "@" + r.skill.version;
function badge(status: string) {
  return (
    <span
      className={
        "badge " +
        (["Published", "Authorized", "Passed", "Active"].includes(status)
          ? "green"
          : ["Rejected", "Failed"].includes(status)
            ? "red"
            : "")
      }
    >
      <i />
      {status}
    </span>
  );
}
function Metric({
  icon: Icon,
  count,
  label,
}: {
  icon: typeof BookOpen;
  count: number;
  label: string;
}) {
  return (
    <span>
      <Icon />
      <b>{count}</b>
      {label}
    </span>
  );
}
function art() {
  return (
    <svg
      className="wave"
      viewBox="0 0 600 230"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="lines">
          <stop stopColor="#4084ff" stopOpacity="0" />
          <stop offset=".58" stopColor="#2468fc" stopOpacity=".64" />
          <stop offset="1" stopColor="#77afff" stopOpacity=".6" />
        </linearGradient>
      </defs>
      {Array.from({ length: 41 }, (_, i) => (
        <path
          key={i}
          d={
            "M 0 " +
            (120 + i * 2) +
            " C 175 " +
            (225 - i * 5) +
            " 280 " +
            (-119 + i * 9) +
            " 420 " +
            (94 + i * 2.7) +
            " S 610 " +
            (195 - i * 7) +
            " 680 " +
            (38 + i * 2)
          }
          stroke="url(#lines)"
          strokeWidth=".85"
          fill="none"
        />
      ))}
      {Array.from({ length: 21 }, (_, i) => (
        <path
          key={i}
          d={
            "M 0 " +
            (60 + i * 4) +
            " Q 165 " +
            (300 - i * 3) +
            " 342 " +
            (130 + i * 3) +
            " T 660 " +
            (35 + i * 6)
          }
          stroke="url(#lines)"
          opacity=".4"
          strokeDasharray="1 5"
          strokeWidth="1.5"
          fill="none"
        />
      ))}
    </svg>
  );
}
function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <div className="bar">
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function App({ access }: { access?: Access }) {
  const token = access?.token ?? localToken,
    wid = access?.wid ?? "";
  const [state, set] = useState<Data>(),
    [page, go] = useState(7),
    [filter, search] = useState(""),
    [selected, pick] = useState(""),
    [docId, inspect] = useState(""),
    [modal, show] = useState(""),
    [err, error] = useState(""),
    [busy, wait] = useState(false),
    [input, edit] = useState<Input>({}),
    [runId, focus] = useState(""),
    [text, type] = useState(""),
    [menu, toggle] = useState(false),
    [authorized, limit] = useState(false);
  async function refresh() {
    try {
      const next = await request(token, wid);
      set(next);
      return next as Data;
    } catch (e) {
      error((e as Error).message);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  function close() {
    show("");
    error("");
  }
  function navigate(p: number) {
    close();
    go(p);
    toggle(false);
    pick("");
    focus("");
    edit({});
    search("");
    limit(false);
    window.scrollTo(0, 0);
  }
  async function act(c: Command, then?: (ref: string, s: Data) => void) {
    wait(true);
    error("");
    try {
      const { ref } = await request(token, wid, c);
      const next = await refresh();
      if (next) {
        close();
        then?.(ref, next);
      }
    } catch (e) {
      error((e as Error).message);
    } finally {
      wait(false);
    }
  }
  if (!state)
    return (
      <div className="loading">
        <NeuralMark />
        {err || "Opening NeuralOS…"}
      </div>
    );
  const { docs, revisions, runs, audit, mode } = state;
  const offline = mode === "Offline";
  const recent = revisions.toReversed();
  const drafts = recent.filter((r) => r.status === "Draft");
  const approvedHistory = policyHistory(state);
  const paused = (r: Revision) =>
    approvedHistory.some(
      (d) =>
        d.title === r.skill.source.title && d.version > r.skill.source.version,
    );
  const active = recent.filter(
    (r, i) =>
      r.status === "Published" &&
      !paused(r) &&
      !recent
        .slice(0, i)
        .some((x) => x.status === "Published" && x.skill.id === r.skill.id),
  );
  const eligible = page === 2 ? drafts : page === 3 ? active : recent;
  const rev = eligible.find((r) => key(r) === selected) || eligible[0];
  const skill = rev?.skill;
  const source = docs.find((d) => d.id === docId);
  const difference = source && compareSource(state, source);
  const confirmChanges = !!rev?.impact?.changes.length && !rev.correction;
  const matches = docs.filter(
    (d) =>
      (!authorized || d.approved) &&
      [d.owner, d.title, d.text]
        .join(" ")
        .toLowerCase()
        .includes(filter.toLowerCase()),
  );
  const run = runs.find((r) => r.id === runId);
  const liveRun =
    run &&
    active.find(
      (r) => r.skill.id === run.skill && r.skill.version === run.version,
    );
  const title = (r: Revision) => names[r.skill.id] + " · v" + r.skill.version;
  const viewDoc = (id: string) => {
    inspect(id);
    show("doc");
  };
  function open(r: Revision, p: number) {
    navigate(p);
    pick(key(r));
  }
  function seeRun(id: string) {
    focus(id);
    const r = runs.find((x) => x.id === id);
    if (r) {
      pick(r.skill + "@" + r.version);
      edit(r.input);
    }
  }
  const feedback = err && <p role="alert">{err}</p>;
  const empty = (message: string, p = 0, label = "Open policies") => (
    <div className="empty">
      <Layers />
      <h3>{message}</h3>
      <button onClick={() => navigate(p)}>
        {label}
        <ArrowRight />
      </button>
    </div>
  );
  const results = (r: Revision) => (
    <section>
      <div className="bar">
        <h3>
          Regression tests · {r.results.filter((t) => t.pass).length}/
          {r.results.length}
        </h3>
        <button
          disabled={busy}
          onClick={() =>
            act({
              action: "evaluate",
              id: r.skill.id,
              version: r.skill.version,
            })
          }
        >
          <RefreshCw />
          Rerun tests
        </button>
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Case</th>
              <th>Expected</th>
              <th>Actual</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {r.results.map((t) => (
              <tr key={t.name}>
                <td>{t.name}</td>
                <td>{t.expected}</td>
                <td>{t.actual}</td>
                <td>{badge(t.pass ? "Passed" : "Failed")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
  const selector = rev && (
    <select
      aria-label="Skill version"
      value={key(rev)}
      onChange={(e) => {
        pick(e.target.value);
        edit({});
        focus("");
      }}
    >
      {eligible.map((r) => (
        <option key={key(r)} value={key(r)}>
          {title(r)} · {r.status}
        </option>
      ))}
    </select>
  );
  function compile(d: Doc) {
    return (
      <button
        className="primary"
        disabled={busy}
        onClick={() =>
          act({ action: "compile", document: d.id }, (ref) => {
            navigate(2);
            pick(ref);
          })
        }
      >
        <Workflow />
        {busy ? "Compiling…" : "Compile draft"}
      </button>
    );
  }
  const options = (r: Revision) => (
    <button onClick={() => open(r, r.status === "Draft" ? 2 : 4)}>
      {r.status === "Draft" ? "Review" : "Inspect"}
      <ChevronRight />
    </button>
  );
  const overview = (
    <>
      <div className="hero">
        {art()}
        <div>
          <div className="eyebrow">
            <Network /> KNOWLEDGE LAYER
          </div>
          <h1>Policy sources</h1>
          <p>Organize trusted sources and compile them into agent skills.</p>
          <div className="stats">
            <Metric icon={BookOpen} count={docs.length} label="Sources" />
            <Metric
              icon={ShieldCheck}
              count={docs.filter((x) => x.approved).length}
              label="Authorized"
            />
            <Metric icon={Layers} count={active.length} label="Active skills" />
          </div>
        </div>
      </div>
      <div className="bar intro">
        <h2>Knowledge sources</h2>
        <button
          className="primary"
          onClick={() => {
            type("");
            show("import");
          }}
        >
          <Plus />
          Import source
        </button>
      </div>
      <section>
        <div className="bar tools">
          <label className="search">
            <Search />
            <input
              placeholder="Search sources, content, or owners"
              value={filter}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <select
            aria-label="Authorization filter"
            value={authorized ? "yes" : "all"}
            onChange={(e) => limit(e.target.value === "yes")}
          >
            <option value="all">All sources</option>
            <option value="yes">Authorized</option>
          </select>
        </div>
        <div className="scroll">
          <table className="sources">
            <thead>
              <tr>
                <th>Source name</th>
                <th>Owner</th>
                <th>Version</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {matches.map((d, i) => {
                const Icon =
                  [Box, Workflow, UserPlus][Number(d.id.split("demo-")[1])] ||
                  FileText;
                return (
                  <tr
                    key={d.id}
                    onClick={() => viewDoc(d.id)}
                    className="click"
                  >
                    <td>
                      <button className="link">
                        <span className={"tile t" + (i % 3)}>
                          <Icon />
                        </span>
                        {d.title}
                      </button>
                    </td>
                    <td>{d.owner}</td>
                    <td>
                      <code>v{d.version}</code>
                    </td>
                    <td>{badge(d.approved ? "Authorized" : "Pending")}</td>
                    <td>
                      <ChevronRight />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!matches.length && <p className="pad">No matching sources.</p>}
      </section>
      <div className="tip">
        <span className="tile">
          <Workflow />
        </span>
        <div>
          <h3>Skill Compiler</h3>
          <p>
            Select a source to inspect its policy and compile a draft for
            review.
          </p>
        </div>
        <button onClick={() => navigate(2)}>
          Review drafts ({drafts.length}) <ArrowRight />
        </button>
      </div>
    </>
  );
  const registry = (history = false) => (
    <>
      {!recent.length ? (
        empty("Compile a source to create your first skill.")
      ) : (
        <section>
          <div className="bar">
            <h3>
              {history ? "All versions" : "Current skills and open drafts"}
            </h3>
            <button onClick={() => navigate(0)}>
              Compile from Brain <ArrowRight />
            </button>
          </div>
          {[...(history ? recent : [...active, ...drafts])].map((r) => (
            <div className="bar item" key={key(r)}>
              <Layers />
              <div className="grow">
                <b>{title(r)}</b>
                <p>
                  {r.skill.source.title} · source v{r.skill.source.version} ·{" "}
                  {r.mode}
                </p>
              </div>
              {badge(
                active.includes(r)
                  ? "Active"
                  : r.status === "Published" && paused(r)
                    ? "Superseded"
                    : r.status,
              )}
              {options(r)}
              {active.includes(r) && (
                <button className="primary" onClick={() => open(r, 3)}>
                  <Play />
                  Simulate
                </button>
              )}
            </div>
          ))}
          {!history && !active.length && !drafts.length && (
            <p className="pad">
              No current skills. Rejected drafts are in version history.
            </p>
          )}
        </section>
      )}
    </>
  );
  const parent =
    rev &&
    recent.find(
      (r) => r.skill.id === skill.id && r.skill.version === rev.parent,
    );
  const review = rev && (
    <>
      <div className="bar intro">
        {selector}
        {badge(rev.status)}
      </div>
      <section className="pad">
        <div className="bar">
          <h2>{title(rev)}</h2>
          <button onClick={() => viewDoc(skill.source.id)}>
            <FileText />
            Source v{skill.source.version}
          </button>
        </div>
        <p>
          {skill.source.title} · {skill.source.owner} · {rev.mode} compiler
        </p>
        {rev.impact && (
          <div className="comparison">
            <div className="bar">
              <strong>Decision changes</strong>
              <span>
                v{rev.parent} → v{skill.version}
              </span>
            </div>
            <p>
              {rev.impact.tested} previous cases replayed ·{" "}
              {rev.impact.changes.length} changed
            </p>
            {rev.impact.changes.map((change, i) => (
              <div className="delta" key={i}>
                <span>{change.name}</span>
                <span>
                  {change.before.replaceAll("_", " ")} →{" "}
                  <b>{change.after.replaceAll("_", " ")}</b>
                </span>
              </div>
            ))}
          </div>
        )}
        {rev.correction && (
          <div className="notice">
            Correction from run {rev.correction.run} · {rev.correction.note} →{" "}
            {rev.correction.expected}
          </div>
        )}
        <div className="notice">
          <b>{skill.approvalGates[0].role} gate</b> · {skill.allowedTools[0]}{" "}
          only · Simulated
        </div>
        {skill.rules.map((r) => {
          const old = parent?.skill.rules.find((x) => x.key === r.key);
          return (
            <div className="rule" key={r.key}>
              <code>L{r.citation.line}</code>
              <div>
                {old && old.value !== r.value && (
                  <del>{old.citation.quote}</del>
                )}
                <div>{r.citation.quote}</div>
              </div>
            </div>
          );
        })}
        <details>
          <summary>Inspect skill JSON</summary>
          <pre>{JSON.stringify(skill, null, 2)}</pre>
        </details>
      </section>
      {results(rev)}
      {rev.status === "Draft" && (
        <div className="bar right">
          <button
            disabled={busy}
            onClick={() =>
              act(
                {
                  action: "review",
                  decision: "reject",
                  id: skill.id,
                  version: skill.version,
                },
                () => navigate(5),
              )
            }
          >
            Reject draft
          </button>
          <button
            className="primary"
            disabled={busy || paused(rev) || rev.results.some((t) => !t.pass)}
            onClick={() =>
              act(
                {
                  action: "review",
                  decision: "approve",
                  ...(confirmChanges ? { acceptChanges: true as const } : {}),
                  id: skill.id,
                  version: skill.version,
                },
                () => open(rev, 3),
              )
            }
          >
            <Check />
            {confirmChanges ? "Accept changes & publish" : "Approve & publish"}
          </button>
        </div>
      )}
    </>
  );
  const simulation = (
    <>
      {!rev ? (
        empty(
          "Publish a reviewed draft to run a simulation.",
          2,
          "Review drafts",
        )
      ) : (
        <>
          <div className="bar intro">
            {selector}
            <code>{skill.allowedTools[0]}</code>
          </div>
          <div className="split">
            <section className="pad">
              <h3>Simulation inputs</h3>
              {Object.entries(skill.inputs).map(([k, t]) => {
                const value = Object.hasOwn(input, k)
                  ? input[k]
                  : Object.keys(input).length
                    ? ""
                    : examples[skill.id][k];
                return (
                  <label key={k}>
                    {k}
                    {t === "boolean" ? (
                      <select
                        value={String(value)}
                        onChange={(e) =>
                          edit({
                            ...examples[skill.id],
                            ...input,
                            [k]: e.target.value === "true",
                          })
                        }
                      >
                        <option>true</option>
                        <option>false</option>
                      </select>
                    ) : (
                      <input
                        type={t === "integer" ? "number" : "text"}
                        value={String(value)}
                        onChange={(e) =>
                          edit({
                            ...examples[skill.id],
                            ...input,
                            [k]:
                              t === "integer" && e.target.value !== ""
                                ? Number(e.target.value)
                                : e.target.value,
                          })
                        }
                      />
                    )}
                  </label>
                );
              })}
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  act(
                    {
                      action: "simulate",
                      key: crypto.randomUUID(),
                      id: skill.id,
                      version: skill.version,
                      tool: skill.allowedTools[0],
                      input: Object.keys(input).length
                        ? input
                        : examples[skill.id],
                    },
                    (ref) => focus(ref),
                  )
                }
              >
                <Play />
                Run simulation
              </button>
            </section>
            <section className="pad">
              <h3>Decision trace</h3>
              {!run ? (
                <p>Run a simulation or select a recorded outcome below.</p>
              ) : (
                <>
                  <h2 className="result">{run.result.outcome}</h2>
                  <p>
                    {names[run.skill]} · v{run.version} · {run.result.reason}
                  </p>
                  <pre>{JSON.stringify(run.input, null, 2)}</pre>
                  {run.result.citations.map((c) => (
                    <div className="rule" key={c.line}>
                      <code>L{c.line}</code>
                      {c.quote}
                    </div>
                  ))}
                  {run.result.preview && (
                    <pre>
                      {JSON.stringify(run.result.preview.payload, null, 2)}
                    </pre>
                  )}
                  <p>
                    {run.result.preview?.tool || "No tool invoked"} · 0 external
                    actions
                  </p>
                  {liveRun &&
                    run.result.outcome.endsWith("_REVIEW") &&
                    !run.resolvedBy && (
                      <div className="bar">
                        <button
                          disabled={busy}
                          onClick={() =>
                            act(
                              {
                                action: "resolve",
                                decision: "reject",
                                run: run.id,
                              },
                              (ref) => focus(ref),
                            )
                          }
                        >
                          Decline
                        </button>
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() =>
                            act(
                              {
                                action: "resolve",
                                decision: "approve",
                                run: run.id,
                              },
                              (ref) => focus(ref),
                            )
                          }
                        >
                          Approve this run
                        </button>
                      </div>
                    )}
                  {liveRun && !run.reviewOf && (
                    <button
                      onClick={() => {
                        type(
                          docs.find((d) => d.id === liveRun.skill.source.id)!
                            .text,
                        );
                        show("correct");
                      }}
                    >
                      <GitPullRequest />
                      Propose correction
                    </button>
                  )}
                  {run.reviewOf && (
                    <button onClick={() => seeRun(run.reviewOf!)}>
                      Original request
                    </button>
                  )}
                  {run.resolvedBy && (
                    <button onClick={() => seeRun(run.resolvedBy!)}>
                      View review
                    </button>
                  )}
                </>
              )}
            </section>
          </div>
          <section>
            <div className="bar">
              <h3>Recorded outcomes</h3>
              <button onClick={() => refresh()}>
                <RefreshCw />
                Refresh
              </button>
            </div>
            {!runs.length && <p className="pad">No simulations yet.</p>}
            {runs.toReversed().map((r) => (
              <button
                key={r.id}
                className="bar item"
                onClick={() => seeRun(r.id)}
              >
                <code>{r.id.slice(0, 8)}</code>
                {names[r.skill]} v{r.version}
                <span className="grow" />
                {r.result.outcome}
                <ChevronRight />
              </button>
            ))}
          </section>
        </>
      )}
    </>
  );
  return (
    <div className={menu ? "shell menu" : "shell"}>
      <aside>
        <Brand />
        <nav>
          {[7, 8, 9, 0, 1, 2, 3, 4, 5, 6].map((i) => {
            const name = pages[i];
            const Icon = icons[i];
            return (
              <div key={name}>
                {[7, 0, 5].includes(i) && (
                  <small>
                    {i === 7
                      ? "Intelligence"
                      : i === 0
                        ? "Skills"
                        : "Governance"}
                  </small>
                )}
                <button
                  className={page === i ? "active" : ""}
                  onClick={() => navigate(i)}
                >
                  <Icon />
                  {name}
                  {i === 2 && drafts.length > 0 && <em>{drafts.length}</em>}
                </button>
              </div>
            );
          })}
        </nav>
        {access ? (
          <button className="account" onClick={access.settings}>
            <span>{access.role[0].toUpperCase()}</span>
            <div>
              {access.name}
              <p>Settings & billing</p>
            </div>
          </button>
        ) : (
          <div className="account">
            <span>LO</span>
            <div>
              Local operator<p>Reviewer</p>
            </div>
          </div>
        )}
      </aside>
      <main>
        <header>
          <button aria-label="Toggle sidebar" onClick={() => toggle(!menu)}>
            <PanelLeft />
          </button>
          <span>{access?.name ?? "Workspace"}</span>
          <ChevronRight />
          <b>{pages[page]}</b>
          <div className="grow" />
          <span className="mode">
            <Monitor />
            {state.managed
              ? state.managed
              : page >= 7
                ? (access?.role ?? "Local workspace")
                : offline
                  ? "Offline compiler"
                  : "LLM compiler"}
          </span>
          <button aria-label="Refresh workspace" onClick={() => refresh()}>
            <RefreshCw />
          </button>
        </header>
        <article>
          {page < 7 && page !== 0 && (
            <div className="intro">
              <h1>{pages[page]}</h1>
              <p>
                {
                  [
                    "",
                    "Inspect skills and run published versions.",
                    "Verify source lines, tool permissions and test results.",
                    "Simulated actions only. Approvals apply to one request.",
                    "Replay isolated checks against a specific version.",
                    "Review every proposal and publication.",
                    "Recorded workspace changes and simulation decisions.",
                  ][page]
                }
              </p>
            </div>
          )}
          {!modal && feedback}
          {page >= 7 ? (
            <Intelligence
              token={token}
              wid={wid}
              page={page}
              go={navigate}
              reload={() => void refresh()}
              art={art}
            />
          ) : page === 0 ? (
            overview
          ) : page === 1 ? (
            registry()
          ) : page === 2 ? (
            review || empty("No drafts awaiting review.")
          ) : page === 3 ? (
            simulation
          ) : page === 4 ? (
            rev ? (
              review
            ) : (
              empty("Compile a draft to run tests.")
            )
          ) : page === 5 ? (
            registry(true)
          ) : (
            <section>
              {!audit.length && <p className="pad">No entries yet.</p>}
              {audit.toReversed().map((a, i) => (
                <div className="bar item" key={i}>
                  <ScrollText />
                  <div className="grow">
                    <b>{a.event}</b>
                    <p>{a.object}</p>
                  </div>
                  <p>
                    {a.actor} · {new Date(a.time).toLocaleString()}
                  </p>
                </div>
              ))}
            </section>
          )}
        </article>
      </main>
      {modal === "doc" && source && (
        <Modal title="Source details" close={close}>
          <h2>{source.title}</h2>
          <p>
            {source.owner} · v{source.version} ·{" "}
            {source.approved ? "Authorized" : "Pending authorization"}
          </p>
          {difference && (
            <div className="comparison">
              <div className="bar">
                <strong>
                  {difference.lines.length
                    ? "Source change"
                    : "No content change"}
                </strong>
                <span>
                  v{difference.prior.version} → v{source.version}
                </span>
              </div>
              {difference.affected.map((r) => (
                <p key={r.id}>
                  Affected skill ·{" "}
                  <b>
                    {names[r.id]} v{r.version}
                  </b>
                </p>
              ))}
              {!!difference.affected.length &&
                !!difference.lines.length &&
                !source.approved && (
                  <p>
                    Authorization pauses this skill until a replacement is
                    reviewed and published.
                  </p>
                )}
              {difference.lines.map((n) => (
                <div className="line-change" key={n}>
                  <code>L{n}</code>
                  <div>
                    <del>{difference.prior.text.split(/\r?\n/)[n - 1]}</del>
                    <strong>{source.text.split(/\r?\n/)[n - 1]}</strong>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="policy">
            {source.text.split(/\r?\n/).map((line, i) => (
              <div key={i} className="rule">
                <code>{i + 1}</code>
                <span>{line}</span>
              </div>
            ))}
          </div>
          <p>
            {!source.approved
              ? "Review the source before authorizing its use."
              : offline
                ? "Offline compiler · Supported policy statements only."
                : "Compiling sends the policy text to the configured model."}
          </p>
          {feedback}
          <div className="bar right">
            {!source.approved ? (
              <button
                disabled={busy || difference?.lines.length === 0}
                className="primary"
                onClick={() =>
                  act({ action: "authorize", document: source.id }, () =>
                    viewDoc(source.id),
                  )
                }
              >
                Authorize source
              </button>
            ) : recent.some(
                (r) =>
                  r.skill.source.id === source.id &&
                  (r.status === "Draft" || active.includes(r)),
              ) ? (
              options(
                recent.find(
                  (r) =>
                    r.skill.source.id === source.id &&
                    (r.status === "Draft" || active.includes(r)),
                )!,
              )
            ) : (
              compile(source)
            )}
          </div>
        </Modal>
      )}
      {(modal === "import" || modal === "correct") && (
        <Modal
          title={modal === "import" ? "Import source" : "Propose correction"}
          close={close}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const field = (k: string) => String(data.get(k));
              if (modal === "import")
                void act(
                  {
                    action: "import",
                    doc: { title: field("title"), owner: field("owner"), text },
                  },
                  (ref) => {
                    search("");
                    limit(false);
                    viewDoc(ref);
                  },
                );
              else
                void act(
                  {
                    action: "propose",
                    run: runId,
                    text,
                    note: field("note"),
                    expected: field("expected"),
                  },
                  (ref) => {
                    navigate(2);
                    pick(ref);
                  },
                );
            }}
          >
            {modal === "import" ? (
              <>
                <label>
                  Source name
                  <input required name="title" maxLength={120} />
                </label>
                <label>
                  Owner
                  <input required name="owner" maxLength={120} />
                </label>
                <label>
                  Text or Markdown file
                  <input
                    type="file"
                    accept=".txt,.md"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        if (f.size > 16000) return error("File too large.");
                        type(await f.text());
                      }
                    }}
                  />
                </label>
              </>
            ) : (
              <>
                <label>
                  Correction note
                  <input required name="note" maxLength={500} />
                </label>
                <label>
                  Expected outcome
                  <select name="expected">
                    {liveRun?.skill.expectedOutputs
                      .filter((o) => o !== run?.result.outcome)
                      .map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                  </select>
                </label>
                <p>
                  Edit the policy below. A new source version will be authorized
                  and tested against this request.{" "}
                  {offline ? "" : "Text goes to the configured model."}
                </p>
              </>
            )}
            <label>
              Policy text
              <textarea
                value={text}
                required
                rows={8}
                onChange={(e) => type(e.target.value)}
              />
            </label>
            <p>
              {text.length} / 4000 characters · Use a sample source as the
              compilation format.
            </p>
            {feedback}
            <button className="primary" disabled={busy || text.length > 4000}>
              {modal === "import"
                ? "Import for review"
                : "Authorize & propose draft"}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  auth ? (
    <Account>{(access) => <App key={access.wid} access={access} />}</Account>
  ) : (
    <App />
  ),
);
