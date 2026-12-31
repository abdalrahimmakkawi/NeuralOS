import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  Search,
  Plus,
  GitBranch,
  ArrowRight,
  FileText,
  RefreshCw,
  Inbox,
  Check,
  ChevronRight,
  X,
  ClipboardList,
  Mail,
  Route,
  BookOpen,
  ExternalLink,
  Download,
  ShieldCheck,
} from "lucide-react";
import type {
  Board,
  Job,
  Evidence,
  BrainCommand,
  Source,
} from "../server/brain.ts";
import { extract } from "./files.ts";
import "./brain.css";

const kinds: Job["kind"][] = ["Research brief", "Email draft", "Route request"];
const groups: Job["team"][] = [
  "Engineering",
  "Finance",
  "Operations",
  "People",
  "Marketing",
  "Triage",
];
const repo = "abdalrahimmakkawi/NeuralOS";
function Dialog({
  close,
  title,
  children,
}: {
  close: () => void;
  title: string;
  children: ReactNode;
}) {
  const d = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    d.current?.showModal();
  }, []);
  return (
    <dialog ref={d} onCancel={close} className="brainDialog">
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
function Status({ s }: { s: string }) {
  return (
    <span
      className={
        "badge " +
        (["Verified", "Current"].includes(s)
          ? "green"
          : ["Cancelled", "Blocked", "Retired"].includes(s)
            ? "red"
            : "")
      }
    >
      <i />
      {s}
    </span>
  );
}
function download(j: Job) {
  const email = j.kind === "Email draft";
  const body =
    j.output +
    "\n\nSources\n" +
    j.evidence
      .map(
        (e, i) =>
          "[" +
          (i + 1) +
          "] " +
          e.title +
          " v" +
          e.version +
          " L" +
          e.line +
          (e.sha
            ? " https://github.com/" +
              repo +
              "/blob/" +
              e.sha +
              "/" +
              e.title +
              "#L" +
              e.line
            : ""),
      )
      .join("\n");
  const content = email
    ? "X-Unsent: 1\r\nSubject: Internal review request\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" +
      btoa(
        Array.from(new TextEncoder().encode(body), (c) =>
          String.fromCharCode(c),
        ).join(""),
      )
        .match(/.{1,76}/g)
        ?.join("\r\n")
    : body;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([content], { type: email ? "message/rfc822" : "text/plain" }),
  );
  link.download = "NeuralOS-" + j.id.slice(0, 8) + (email ? ".eml" : ".txt");
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export function Intelligence({
  token,
  wid,
  page,
  go,
  reload,
  art,
}: {
  token: string;
  wid: string;
  page: number;
  go: (p: number) => void;
  reload: () => void;
  art: () => ReactNode;
}) {
  const [data, set] = useState<Board>(),
    [err, error] = useState(""),
    [busy, wait] = useState(false),
    [notice, say] = useState(""),
    [query, ask] = useState(""),
    [hits, results] = useState<Evidence[]>(),
    [scope, select] = useState(""),
    [modal, show] = useState(""),
    [source, inspect] = useState<Source>(),
    [body, write] = useState(""),
    [title, name] = useState(""),
    [jobId, focus] = useState(""),
    [kind, choose] = useState<Job["kind"]>("Research brief"),
    [team, assign] = useState("Auto"),
    [group, filter] = useState(""),
    [useModel, enable] = useState(true);
  const nonce = useRef("");
  async function api(c?: BrainCommand) {
    const r = await fetch("/api/brain", {
      method: c ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "X-Workspace": wid,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(c),
    });
    const x = await r.json();
    if (!r.ok) throw Error(x.error);
    return c ? x.result : x;
  }
  async function load() {
    try {
      set(await api());
    } catch (e) {
      error((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
    const t = setInterval(() => {
      if (page === 9) void load();
    }, 3000);
    return () => clearInterval(t);
  }, [page]);
  async function act(c: BrainCommand, then?: (r: any) => void) {
    wait(true);
    error("");
    say("");
    try {
      const r = await api(c);
      if (c.action !== "search" && c.action !== "source") {
        await load();
        reload();
        results(undefined);
      }
      then?.(r);
    } catch (e) {
      error((e as Error).message);
    } finally {
      wait(false);
    }
  }
  function close() {
    error("");
    show("");
  }
  function open(s: Source) {
    void act({ action: "source", id: s.id }, (text) => {
      inspect(s);
      write(text);
      show("document");
    });
  }
  function task(k: Job["kind"]) {
    choose(k);
    assign("Auto");
    nonce.current = crypto.randomUUID();
    show("task");
  }
  const problem = err && <p role="alert">{err}</p>;
  if (!data) return problem || <p>Opening the company index…</p>;
  const current = data.sources.filter((s) => s.status === "Current");
  const pending = data.sources.filter((s) => s.status === "Pending");
  const queue = data.jobs.filter(
    (j) => !["Verified", "Cancelled"].includes(j.status),
  );
  const job = data.jobs.find((j) => j.id === jobId);
  const stale = job?.evidence.some((e) => !current.some((s) => s.id === e.id));
  const evidence = (rows: Evidence[]) =>
    rows.map((e, i) => (
      <div className="excerpt" key={e.id + ":" + e.line}>
        <div className="bar">
          <button
            className="link"
            onClick={() => open(data.sources.find((s) => s.id === e.id)!)}
          >
            [{i + 1}] {e.title} · L{e.line}
          </button>
          {e.sha ? (
            <a
              href={
                "https://github.com/" +
                repo +
                "/blob/" +
                e.sha +
                "/" +
                e.title +
                "#L" +
                e.line
              }
              target="_blank"
              rel="noreferrer"
            >
              {e.sha.slice(0, 7)} <ExternalLink />
            </a>
          ) : (
            <small>
              {e.owner} · v{e.version}
            </small>
          )}
        </div>
        <code>{e.quote}</code>
      </div>
    ));
  const sourceList = (rows: Source[]) => (
    <section>
      {rows.map((s) => (
        <button className="item bar entry" key={s.id} onClick={() => open(s)}>
          <span className="tile">{s.sha ? <GitBranch /> : <FileText />}</span>
          <div className="grow">
            <b>{s.title}</b>
            <p>
              {s.sha
                ? repo + " · " + s.sha.slice(0, 7)
                : s.owner + " · workspace"}{" "}
              · v{s.version}
            </p>
          </div>
          <Status s={s.status} />
          <ChevronRight />
        </button>
      ))}
    </section>
  );
  const jobs = (rows: Job[]) => (
    <section>
      {!rows.length && <p className="pad">No tasks in this queue.</p>}
      {rows.map((j) => (
        <button
          className="bar item entry"
          key={j.id}
          onClick={() => {
            focus(j.id);
            show("job");
          }}
        >
          <span className="tile">
            {j.kind === "Email draft" ? (
              <Mail />
            ) : j.kind === "Research brief" ? (
              <BookOpen />
            ) : (
              <Route />
            )}
          </span>
          <div className="grow">
            <b>{j.request}</b>
            <p>
              {j.kind} · {j.team} · {new Date(j.created).toLocaleString()}
            </p>
          </div>
          <Status s={j.status} />
          <ChevronRight />
        </button>
      ))}
    </section>
  );
  const picker = (
    <select
      aria-label="Search scope"
      value={scope}
      onChange={(e) => {
        select(e.target.value);
        results(undefined);
      }}
    >
      <option value="">All current sources</option>
      {current.map((s) => (
        <option key={s.id} value={s.id}>
          {s.title}
        </option>
      ))}
    </select>
  );
  const actions = (
    <div className="actionRow">
      {kinds.map((k, i) => {
        const Icon = [ClipboardList, Mail, Route][i];
        return (
          <button key={k} onClick={() => task(k)}>
            <Icon />
            {k}
            <ArrowRight />
          </button>
        );
      })}
    </div>
  );
  return (
    <div className="intelligence">
      {!modal && problem}
      {notice && !modal && <p className="notice">{notice}</p>}
      {page === 7 ? (
        <>
          <div className="hero">
            {art()}
            <div className="eyebrow">
              <GitBranch />
              {current.filter((s) => s.sha).length} GITHUB FILES ·{" "}
              {current.length} CURRENT SOURCES
            </div>
            <h1>Company Brain</h1>
            <p>
              Find evidence, assign work and review what your agents produce.
            </p>
            <form
              className="ask"
              onSubmit={(e) => {
                e.preventDefault();
                void act(
                  { action: "search", query, source: scope || undefined },
                  results,
                );
              }}
            >
              <Search />
              <input
                required
                minLength={2}
                maxLength={450}
                aria-label="Search company knowledge"
                placeholder="How do we build and preview the app?"
                value={query}
                onChange={(e) => {
                  ask(e.target.value);
                  results(undefined);
                }}
              />
              <button className="primary" disabled={busy}>
                Search
              </button>
            </form>
            <div className="scope">
              {picker}
              <span>
                {data.model
                  ? (wid ? "" : "Local · ") + data.model
                  : data.preview
                    ? "Managed AI preview · exact excerpts"
                    : "Exact excerpts"}
              </span>
            </div>
          </div>
          <div className="bar intro">
            <h2>Agent actions</h2>
            <span className="grow" />
            <button
              disabled={busy}
              onClick={() =>
                act({ action: "auditRepo" }, (ids) => {
                  filter("");
                  go(9);
                  say(
                    ids.length +
                      " repository findings linked to tasks. Existing requests were reused.",
                  );
                })
              }
            >
              <GitBranch />
              Review repository
            </button>
            <button onClick={() => go(9)}>
              Task queue ({queue.length}) <ChevronRight />
            </button>
          </div>
          {actions}
          {hits ? (
            <section className="pad">
              <div className="bar">
                <h3>Source matches · {hits.length}</h3>
                <button onClick={() => results(undefined)}>Clear</button>
              </div>
              {!hits.length && (
                <p>
                  No supporting evidence found. Try a different phrase or
                  authorize another source.
                </p>
              )}
              {evidence(hits)}
            </section>
          ) : (
            <>
              <div className="bar intro">
                <h2>Sources</h2>
                <button onClick={() => go(8)}>
                  Manage library <ArrowRight />
                </button>
              </div>
              {sourceList([...pending, ...current].slice(0, 4))}
            </>
          )}
        </>
      ) : page === 8 ? (
        <>
          <div className="bar intro">
            <h1>Source library</h1>
            <button
              className="primary"
              onClick={() => {
                write("");
                name("");
                show("upload");
              }}
            >
              <Plus />
              Add document
            </button>
          </div>
          <section className="pad">
            <div className="bar">
              <div>
                <h3>
                  <GitBranch /> {repo}
                </h3>
                <p>Read-only · master · 9 selected files</p>
              </div>
              <button
                disabled={busy}
                onClick={() =>
                  act({ action: "sync" }, (n) =>
                    say(n + " new versions staged for review."),
                  )
                }
              >
                <RefreshCw />
                Sync GitHub
              </button>
            </div>
            <p>
              Changed versions require approval. Workspace uploads stay out of
              the external agent API.
            </p>
          </section>
          {pending.length > 0 && (
            <>
              <h2 className="intro">Awaiting approval</h2>
              {sourceList(pending)}
            </>
          )}
          <h2 className="intro">Current sources</h2>
          {sourceList(current)}
          <details>
            <summary>Retired versions</summary>
            {sourceList(data.sources.filter((s) => s.status === "Retired"))}
          </details>
        </>
      ) : (
        <>
          <div className="bar intro">
            <h1>Task queue</h1>
            <button
              className="primary"
              onClick={() => {
                ask("");
                task("Research brief");
              }}
            >
              <Plus />
              New task
            </button>
          </div>
          <div className="bar intro">
            <p>
              Each approved task runs in this workspace. Review outputs before
              using them.
            </p>
            <select
              aria-label="Team queue"
              value={group}
              onChange={(e) => filter(e.target.value)}
            >
              <option value="">All teams</option>
              {groups.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </div>
          {jobs(data.jobs.filter((j) => !group || j.team === group))}
        </>
      )}
      {modal === "task" && (
        <Dialog close={close} title="Assign to an agent">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void act(
                {
                  action: "submit",
                  key: nonce.current,
                  request: query,
                  team: team as Job["team"] | "Auto",
                  kind,
                  source: scope || undefined,
                  useModel:
                    !!data.model && useModel && kind !== "Route request",
                },
                (id) => {
                  focus(id);
                  filter("");
                  go(9);
                  show("job");
                },
              );
            }}
          >
            <label>
              Action
              <select
                value={kind}
                onChange={(e) => choose(e.target.value as Job["kind"])}
              >
                {kinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <label>
              Instructions
              <textarea
                rows={4}
                minLength={4}
                maxLength={450}
                required
                value={query}
                onChange={(e) => {
                  ask(e.target.value);
                  results(undefined);
                }}
              />
            </label>
            <label>
              Assigned team
              <select value={team} onChange={(e) => assign(e.target.value)}>
                <option>Auto</option>
                {groups.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label>Evidence scope{picker}</label>
            {data.model && kind !== "Route request" && (
              <label className="inline">
                <input
                  type="checkbox"
                  checked={useModel}
                  onChange={(e) => enable(e.target.checked)}
                />{" "}
                Use {data.model}
              </label>
            )}
            <p>
              {kind === "Route request"
                ? "Updates the workspace queue. No external notifications."
                : "Review the selected evidence before releasing this task. No email is sent."}
            </p>
            {problem}
            <button disabled={busy} className="primary">
              Create task
            </button>
          </form>
        </Dialog>
      )}
      {modal === "job" && job && (
        <Dialog close={close} title={job.kind}>
          <Status s={job.status} />
          <h3 className="taskTitle">{job.request}</h3>
          <p>
            {job.team} · requested by {job.actor} ·{" "}
            {job.method || (job.useModel ? "AI gateway" : "Local rules")}
          </p>
          {stale && (
            <p role="alert">
              Source withdrawn or superseded. Submit a new request.
            </p>
          )}
          {job.status === "Running" && (
            <p className="notice">Agent working. You can close this panel.</p>
          )}
          {job.output && (
            <>
              <pre>{job.output}</pre>
              <button onClick={() => download(job)}>
                <Download />
                {job.kind === "Email draft"
                  ? "Download unsent .eml"
                  : "Download result"}
              </button>
            </>
          )}
          {job.note && <p className="notice">{job.note}</p>}
          {job.status === "Verified" && !stale && (
            <button
              disabled={busy}
              onClick={() =>
                act({ action: "remember", id: job.id }, () => {
                  close();
                  go(8);
                  say("Verification note saved for source review.");
                })
              }
            >
              Propose note as knowledge
            </button>
          )}
          {job.evidence.length > 0 && (
            <>
              <h3 className="taskTitle">Supporting evidence</h3>
              {evidence(job.evidence)}
            </>
          )}
          {problem}
          {job.status === "Review" && !stale && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void act({
                  action: "verify",
                  id: job.id,
                  note: String(new FormData(e.currentTarget).get("note")),
                });
              }}
            >
              <label>
                Verification note
                <input
                  name="note"
                  required
                  maxLength={1500}
                  placeholder="What did you verify?"
                />
              </label>
              <button className="primary" disabled={busy}>
                <Check />
                Verify & close
              </button>
            </form>
          )}
          <div className="bar right">
            {!["Cancelled", "Verified"].includes(job.status) && (
              <button
                disabled={busy}
                onClick={() => act({ action: "cancel", id: job.id })}
              >
                Cancel task
              </button>
            )}
            {job.status === "Requested" && !stale && (
              <button
                className="primary"
                disabled={busy}
                onClick={() => act({ action: "release", id: job.id })}
              >
                <ShieldCheck />
                Approve & run
              </button>
            )}
          </div>
        </Dialog>
      )}
      {modal === "document" && source && (
        <Dialog title={source.title} close={close}>
          <Status s={source.status} />
          <p>
            {source.owner} · v{source.version} · {source.sha.slice(0, 7)}
          </p>
          <pre>
            {body
              .split(/\r?\n/)
              .map((line, i) => i + 1 + "   " + line)
              .join("\n")}
          </pre>
          {problem}
          <div className="bar right">
            {!source.policy && source.status !== "Retired" && (
              <button
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      "Retire this version? Dependent work will be blocked.",
                    )
                  )
                    void act({ action: "withdraw", id: source.id }, () => {
                      select("");
                      close();
                    });
                }}
              >
                Retire version
              </button>
            )}
            {source.status === "Pending" && (
              <button
                disabled={busy}
                className="primary"
                onClick={() =>
                  act({ action: "approve", id: source.id }, () => {
                    select("");
                    close();
                  })
                }
              >
                Approve source
              </button>
            )}
            {source.status === "Current" && (
              <button
                className="primary"
                onClick={() => {
                  select(source.id);
                  results(undefined);
                  go(7);
                  close();
                }}
              >
                Search this file
              </button>
            )}
          </div>
        </Dialog>
      )}
      {modal === "upload" && (
        <Dialog title="Add workspace document" close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const owner = String(new FormData(e.currentTarget).get("owner"));
              void act(
                { action: "import", file: { title, owner, text: body } },
                close,
              );
            }}
          >
            <label>
              PDF, DOCX, Markdown or plain text
              <input
                type="file"
                accept=".pdf,.docx,.txt,.md,.csv"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  wait(true);
                  write("");
                  error("");
                  try {
                    write(await extract(f));
                    name(f.name);
                  } catch (x) {
                    error((x as Error).message);
                  } finally {
                    wait(false);
                  }
                }}
              />
            </label>
            <label>
              Document title
              <input
                value={title}
                onChange={(e) => name(e.target.value)}
                required
                maxLength={140}
              />
            </label>
            <label>
              Owner
              <input name="owner" required maxLength={140} />
            </label>
            <label>
              Extracted text
              <textarea
                required
                value={body}
                rows={7}
                maxLength={200000}
                onChange={(e) => write(e.target.value)}
              />
            </label>
            <p>
              Check the extracted text. Reusing a title creates a new version.
            </p>
            {problem}
            <button className="primary" disabled={busy}>
              Submit for approval
            </button>
          </form>
        </Dialog>
      )}
    </div>
  );
}
