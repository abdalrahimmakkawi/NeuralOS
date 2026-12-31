import { requireThat, type Query } from "./db.ts";

// A single atomic upsert per verified subject. The DB clock is shared by all
// replicas. Expired buckets are overwritten, never accumulated per minute.
export async function throttle(
  q: Query,
  kind: "user" | "connector",
  subject: string,
) {
  const cap = kind === "user" ? 150 : 1200;
  const rows = await q(
    `insert into neural.rate_windows as w(kind,subject,bucket,hits)
 values ($1,$2,date_trunc('minute',statement_timestamp()),1)
 on conflict(kind,subject) do update
 set bucket=greatest(w.bucket,excluded.bucket),
 hits=case when excluded.bucket>w.bucket then 1 else w.hits+1 end
 where excluded.bucket>w.bucket or w.hits<$3 returning hits`,
    [kind, subject, cap],
  );
  requireThat(rows.length, 429, "Slow down and retry in one minute.");
}
