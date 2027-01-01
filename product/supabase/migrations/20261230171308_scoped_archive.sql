alter function neural.actor() set search_path='';
alter function neural.internal() set search_path='';
create index inference_workspace on neural.inference(workspace,expires);

-- The server issues a short-lived exact-path grant after validating an import.
create table neural.archive_permits (
 path text primary key,
 workspace uuid not null references neural.spaces(id) on delete cascade,
 actor uuid not null,
 expires timestamptz not null default now()+interval '30 seconds',
 check (split_part(path,'/',1)=workspace::text)
);
create index archive_workspace on neural.archive_permits(workspace,expires);
alter table neural.archive_permits enable row level security;
revoke all on neural.archive_permits from public,authenticated;
grant select,insert,delete on neural.archive_permits to neural_runtime;
grant select(path) on neural.archive_permits to authenticated;
create policy issue on neural.archive_permits to neural_runtime
 using (neural.allowed(workspace) and actor::text=neural.actor())
 with check (neural.allowed(workspace) and actor::text=neural.actor());
create policy own_permit on neural.archive_permits for select to authenticated
 using (actor=(select auth.uid()) and expires>now() and exists(
  select 1 from neural.spaces s where s.id=workspace
 ));
create policy neural_sources_archive on storage.objects for insert to authenticated
 with check (bucket_id='neural-sources' and exists(
  select 1 from neural.archive_permits p where p.path=storage.objects.name
 ));
