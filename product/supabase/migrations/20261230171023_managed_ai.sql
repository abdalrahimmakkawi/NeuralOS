begin;
-- Keep explicit opt-outs, BYOK and paired connectors. Earlier versions recorded
-- every deliberate provider change as a gateway audit event.
alter table neural.spaces alter column gateway set default '{"provider":"managed","model":"Auto"}';
update neural.spaces s set gateway='{"provider":"managed","model":"Auto"}', revision=revision+1
where gateway->>'provider'='offline'
and not exists(select 1 from neural.audit where workspace=s.id and event='gateway');

-- Amounts are integer billionths of USD. Holds survive crashes and timeouts.
create table neural.managed_calls (
 id uuid primary key default gen_random_uuid(),
 workspace uuid not null references neural.spaces(id),
 period text not null,
 purpose text not null check (purpose in ('compile','evidence')),
 model text not null,
 status text not null default 'held' check(status in ('held','settled','uncertain')),
 input_tokens integer, output_tokens integer, cached_tokens integer,
 tokens integer not null check(tokens>0),
 nanos bigint not null check(nanos>=0),
 created timestamptz not null default now(),
 check (status!='settled' or (input_tokens is not null and output_tokens is not null
    and cached_tokens is not null and input_tokens>=cached_tokens and cached_tokens>=0
    and output_tokens>=0 and tokens=input_tokens+output_tokens))
);
create index managed_month on neural.managed_calls(workspace,period);
alter table neural.managed_calls enable row level security;
create policy tenant on neural.managed_calls to neural_runtime
 using(neural.allowed(workspace)) with check(neural.allowed(workspace));
-- Aggregate only. No workspace identifier, model, prompt, or account information.
create table neural.managed_total (
 period text primary key, nanos bigint not null check(nanos>=0)
);
alter table neural.managed_total enable row level security;
create policy server_only on neural.managed_total to neural_runtime
 using(neural.internal()) with check(neural.internal());
revoke all on neural.managed_calls,neural.managed_total from public,authenticated;
grant select,insert,update on neural.managed_calls,neural.managed_total to neural_runtime;
commit;
