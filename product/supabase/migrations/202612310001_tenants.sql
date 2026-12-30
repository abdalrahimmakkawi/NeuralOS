begin;
create schema neural;
revoke all on schema neural from public;
create role neural_runtime nologin nobypassrls;
grant usage on schema neural to neural_runtime, authenticated;
create function neural.internal() returns boolean language sql stable as $$
 select coalesce(current_setting('neural.internal',true),'')='worker'
$$;
create function neural.actor() returns text language sql stable as $$
 select nullif(current_setting('neural.actor',true),'')
$$;
create table neural.spaces (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id),
 name text not null check(length(name) between 1 and 80),
 plan text not null check(plan in ('individual','team')), unique(owner_id,plan),
 members jsonb not null, check (members->owner_id::text->>'role' is not distinct from 'owner'),
 trial_until timestamptz not null default now()+interval '14 days',
 subscription text unique, paid_until timestamptz,
 gateway jsonb not null default '{"provider":"offline","model":"Rules"}',
 connector_hash text unique, state jsonb, revision integer not null default 0,
 created timestamptz default now()
);
alter table neural.spaces enable row level security;
create policy tenant on neural.spaces to neural_runtime
 using(neural.internal() or members ? neural.actor())
 with check(neural.internal() or members ? neural.actor());
create policy visible on neural.spaces for select to authenticated
 using(members ? ((select auth.uid())::text));
grant select(id) on neural.spaces to authenticated;
create function neural.allowed(wid uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select neural.internal() or exists(select 1 from neural.spaces where id=wid and members ? neural.actor())
$$;
create table neural.invites (
 workspace uuid not null references neural.spaces(id) on delete cascade, digest text primary key,
 email text not null, role text not null check(role in ('admin','member')),
 expires timestamptz not null default now()+interval '48 hours', unique(workspace,email)
);
create table neural.usage (
 workspace uuid not null references neural.spaces(id) on delete cascade,
 period text not null, metric text not null, count integer not null check(count>0),
 primary key(workspace,period,metric)
);
create table neural.jobs (
 workspace uuid not null references neural.spaces(id) on delete cascade,
 id uuid not null, status text not null check(status in ('ready','running','done','cancelled','failed')),
 binding text, attempts integer not null default 0, due timestamptz not null default now(), lease uuid, primary key(workspace,id)
);
create index runnable on neural.jobs(due) where status in ('ready','running');
create table neural.inference (
 workspace uuid not null references neural.spaces(id) on delete cascade,
 id uuid primary key default gen_random_uuid(), token_hash text not null,
 request jsonb not null, answer jsonb, claimed boolean not null default false,
 expires timestamptz not null default now()+interval '50 seconds'
);
create table neural.audit (
 workspace uuid not null references neural.spaces(id) on delete cascade,
 actor text not null,event text not null, created timestamptz not null default now()
);
create index history on neural.audit(workspace,created desc);
do $$
declare t text;
begin
 foreach t in array array['invites','usage','jobs','inference','audit'] loop
 execute format('alter table neural.%I enable row level security',t);
 execute format('create policy tenant on neural.%I to neural_runtime using(neural.allowed(workspace)) with check(neural.allowed(workspace))',t);
 end loop;
end $$;
revoke all on neural.invites,neural.jobs,neural.usage,neural.inference,neural.audit from public,authenticated;
grant select,insert,update,delete on all tables in schema neural to neural_runtime;
revoke update,delete on neural.audit from neural_runtime;
revoke delete on neural.spaces from neural_runtime;
revoke execute on all functions in schema neural from public;
grant execute on all functions in schema neural to neural_runtime;
commit;
