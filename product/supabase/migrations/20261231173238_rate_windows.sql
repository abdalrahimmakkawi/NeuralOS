begin;
create table neural.rate_windows (
  kind text not null check (kind in ('user','connector')),
  subject uuid not null,
  bucket timestamptz not null,
  hits int not null check(hits > 0),
  primary key(kind,subject)
);
alter table neural.rate_windows enable row level security;
revoke all on neural.rate_windows from public, authenticated;
grant select,insert,update,delete on neural.rate_windows to neural_runtime;
create policy rate_actor on neural.rate_windows to neural_runtime
  using (neural.internal() or (kind='user' and subject::text=neural.actor()))
  with check (neural.internal() or (kind='user' and subject::text=neural.actor()));
commit;
