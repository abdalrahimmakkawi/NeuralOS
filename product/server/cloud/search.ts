import { Brain, lines } from "../brain.ts";
import { Workspace, policyHistory } from "../store.ts";
import type { Space } from "./db.ts";
import { createHash } from "node:crypto";

function projection() {
  const workspace = new Workspace(":memory:");
  const brain = new Brain(workspace);
  return { workspace, brain, bytes: 0 };
}
type Projection = ReturnType<typeof projection>;
type Source = {
  id: string;
  title: string;
  owner: string;
  version: number;
  created: string;
  status: string;
  sha: string;
  body: string;
  stream: string;
};

// Each entry holds only current authorized sources. Never cache permissions,
// job state, sessions, generated output or a database used to commit actions.
export class SearchCache {
  private entries = new Map<string, Projection>();
  indexed = 0;
  close() {
    for (const e of this.entries.values()) e.workspace.db.close();
    this.entries.clear();
  }
  find(
    space: Pick<Space, "id" | "state">,
    query: string,
    agent = false,
    source?: string,
  ) {
    const entry = this.entries.get(space.id) ?? projection();
    this.entries.delete(space.id);
    try {
      const { workspace: w, brain } = entry;
      const docs = space.state ? policyHistory(space.state.workspace) : [];
      const active = new Map(docs.map((d) => [d.title, d]));
      const policies = [...active.values()];
      const sources = (space.state?.sources ?? []) as Source[];
      const current = sources.filter((d) => d.status === "Current");
      const keep = new Map(current.map((d) => [d.id, d]));
      entry.bytes = 0;
      const db = w.db;
      // Resynchronize from the authorized snapshot on every lookup, even if
      // concurrent requests finish out of revision order. No await in this section.
      const known = new Map(
        db
          .prepare("select id,hash from sources")
          .all()
          .map((d) => [String(d.id), String(d.hash)]),
      );
      const drop = db.prepare("delete from passages where source=?");
      const remove = db.prepare("delete from sources where id=?");
      const insert = db.prepare(
        "insert into sources values(?,?,?,?,?,?,?,?,?,?)",
      );
      const put = db.prepare("insert into passages values(?,?,?)");
      db.exec("begin");
      for (const id of known.keys())
        if (!keep.has(id)) {
          drop.run(id);
          remove.run(id);
        }
      for (const d of current) {
        entry.bytes += Buffer.byteLength(d.body);
        const signature = createHash("sha256")
          .update(JSON.stringify([d.title, d.version, d.owner, d.sha, d.body]))
          .digest("hex");
        if (signature === known.get(d.id)) continue;
        if (known.has(d.id)) {
          drop.run(d.id);
          remove.run(d.id);
        }
        insert.run(
          d.id,
          d.title,
          d.owner,
          d.sha,
          d.version,
          "Current",
          d.created,
          d.body,
          signature,
          d.stream,
        );
        for (const row of lines(d.title, d.body))
          put.run(row.quote, d.id, row.line);
        this.indexed++;
      }
      const data = JSON.stringify({
        docs: policies,
        revisions: [],
        runs: [],
        audit: [],
      });
      entry.bytes += Buffer.byteLength(data);
      db.prepare("update workspace set body=? where id=1").run(data);
      db.exec("commit");
      const result = brain.find(query, agent, source);
      this.entries.set(space.id, entry);
      let size = Array.from(this.entries.values()).reduce(
        (sum, e) => sum + e.bytes,
        0,
      );
      while (this.entries.size > 4 || size > 8_000_000) {
        const [id, old] = this.entries.entries().next().value!;
        this.entries.delete(id);
        size -= old.bytes;
        old.workspace.db.close();
      }
      return result;
    } catch (error) {
      entry.workspace.db.close();
      throw error;
    }
  }
}
