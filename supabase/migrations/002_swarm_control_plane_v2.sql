-- Swarm durable control-plane v2. Apply only through an explicitly approved Supabase migration.
create extension if not exists pgcrypto;

create table if not exists public.swarm_workers (
  worker_id text primary key check (length(worker_id) between 1 and 128),
  worker_kind text not null check (worker_kind in ('dots','service')),
  role text not null check (length(role) between 1 and 80),
  brain text,
  provider text,
  model text,
  capabilities text[] not null default '{}',
  status text not null default 'registered' check (status in ('registered','idle','running','stale','blocked','disabled')),
  registered_at timestamptz not null default now(),
  last_heartbeat_at timestamptz,
  last_seen_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  check ((worker_kind='dots' and brain is not null) or worker_kind='service')
);

create table if not exists public.swarm_tasks (
  task_id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  target_kind text not null check (target_kind in ('dots','service')),
  required_capabilities text[] not null default '{}',
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued','leased','completed','failed','cancelled')),
  assigned_worker_id text references public.swarm_workers(worker_id),
  lease_epoch bigint not null default 0,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists swarm_tasks_queue_idx on public.swarm_tasks(target_kind,created_at) where status='queued';

create table if not exists public.swarm_leases (
  task_id uuid primary key references public.swarm_tasks(task_id) on delete cascade,
  worker_id text not null references public.swarm_workers(worker_id),
  fencing_token bigint not null check (fencing_token > 0),
  lease_until timestamptz not null,
  claimed_at timestamptz not null default now(),
  released_at timestamptz,
  unique(task_id,fencing_token)
);
create index if not exists swarm_leases_expiry_idx on public.swarm_leases(lease_until) where released_at is null;

create table if not exists public.swarm_heartbeats (
  worker_id text primary key references public.swarm_workers(worker_id) on delete cascade,
  observed_at timestamptz not null,
  received_at timestamptz not null default now(),
  sequence bigint not null default 1 check(sequence > 0),
  metadata jsonb not null default '{}'::jsonb
);

create table if not exists public.swarm_inference_counters (
  event_id text primary key,
  worker_id text not null references public.swarm_workers(worker_id),
  task_id uuid not null references public.swarm_tasks(task_id),
  fencing_token bigint not null,
  brain text not null,
  provider text not null,
  model text not null,
  input_tokens bigint not null default 0 check(input_tokens >= 0),
  output_tokens bigint not null default 0 check(output_tokens >= 0),
  output_sha256 text not null check(output_sha256 ~ '^[0-9a-f]{64}$'),
  completed_at timestamptz not null default now(),
  unique(task_id,event_id)
);

create table if not exists public.swarm_receipt_links (
  receipt_hash text primary key check(receipt_hash ~ '^[0-9a-f]{64}$'),
  task_id uuid not null references public.swarm_tasks(task_id),
  worker_id text not null references public.swarm_workers(worker_id),
  fencing_token bigint not null,
  linked_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);

alter table public.swarm_workers enable row level security;
alter table public.swarm_tasks enable row level security;
alter table public.swarm_leases enable row level security;
alter table public.swarm_heartbeats enable row level security;
alter table public.swarm_inference_counters enable row level security;
alter table public.swarm_receipt_links enable row level security;

drop policy if exists swarm_workers_service_role on public.swarm_workers;
create policy swarm_workers_service_role on public.swarm_workers for all to service_role using (true) with check (true);
drop policy if exists swarm_tasks_service_role on public.swarm_tasks;
create policy swarm_tasks_service_role on public.swarm_tasks for all to service_role using (true) with check (true);
drop policy if exists swarm_leases_service_role on public.swarm_leases;
create policy swarm_leases_service_role on public.swarm_leases for all to service_role using (true) with check (true);
drop policy if exists swarm_heartbeats_service_role on public.swarm_heartbeats;
create policy swarm_heartbeats_service_role on public.swarm_heartbeats for all to service_role using (true) with check (true);
drop policy if exists swarm_inference_service_role on public.swarm_inference_counters;
create policy swarm_inference_service_role on public.swarm_inference_counters for all to service_role using (true) with check (true);
drop policy if exists swarm_receipts_service_role on public.swarm_receipt_links;
create policy swarm_receipts_service_role on public.swarm_receipt_links for all to service_role using (true) with check (true);

revoke all on public.swarm_workers,public.swarm_tasks,public.swarm_leases,public.swarm_heartbeats,public.swarm_inference_counters,public.swarm_receipt_links from anon,authenticated;
grant select,insert,update,delete on public.swarm_workers,public.swarm_tasks,public.swarm_leases,public.swarm_heartbeats,public.swarm_inference_counters,public.swarm_receipt_links to service_role;

create or replace function public.register_swarm_worker(p_worker jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare w public.swarm_workers%rowtype;
begin
  if p_worker->>'worker_id' is null or p_worker->>'worker_kind' not in ('dots','service') then raise exception 'INVALID_WORKER' using errcode='22023'; end if;
  insert into public.swarm_workers(worker_id,worker_kind,role,brain,provider,model,capabilities,metadata)
  values(p_worker->>'worker_id',p_worker->>'worker_kind',p_worker->>'role',p_worker->>'brain',p_worker->>'provider',p_worker->>'model',
    coalesce(array(select jsonb_array_elements_text(coalesce(p_worker->'capabilities','[]'::jsonb))),'{}'),coalesce(p_worker->'metadata','{}'::jsonb))
  on conflict(worker_id) do update set last_seen_at=now()
  where swarm_workers.worker_kind=excluded.worker_kind and swarm_workers.role=excluded.role and coalesce(swarm_workers.brain,'')=coalesce(excluded.brain,'');
  if not found then raise exception 'WORKER_IDENTITY_CONFLICT' using errcode='23505'; end if;
  select * into w from public.swarm_workers where worker_id=p_worker->>'worker_id';
  return jsonb_build_object('worker_id',w.worker_id,'worker_kind',w.worker_kind,'status',w.status,'registered_at',w.registered_at);
end $$;

create or replace function public.heartbeat_swarm_worker(p_worker_id text,p_observed_at timestamptz default now(),p_metadata jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare h public.swarm_heartbeats%rowtype;
begin
  if p_observed_at > now()+interval '5 minutes' or p_observed_at < now()-interval '1 hour' then raise exception 'HEARTBEAT_CLOCK_SKEW' using errcode='22023'; end if;
  update public.swarm_workers set last_heartbeat_at=p_observed_at,last_seen_at=now(),
    status=case when status in ('blocked','disabled') then status when status='running' then 'running' else 'idle' end
    where worker_id=p_worker_id;
  if not found then raise exception 'WORKER_NOT_FOUND' using errcode='P0002'; end if;
  insert into public.swarm_heartbeats(worker_id,observed_at,received_at,sequence,metadata)
  values(p_worker_id,p_observed_at,now(),1,coalesce(p_metadata,'{}'::jsonb))
  on conflict(worker_id) do update set observed_at=excluded.observed_at,received_at=now(),
    sequence=swarm_heartbeats.sequence+1,metadata=excluded.metadata
  returning * into h;
  return jsonb_build_object('worker_id',h.worker_id,'observed_at',h.observed_at,'sequence',h.sequence);
end $$;

create or replace function public.create_swarm_task(p_task jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare t public.swarm_tasks%rowtype;
begin
  insert into public.swarm_tasks(idempotency_key,target_kind,required_capabilities,payload_sha256,payload)
  values(p_task->>'idempotency_key',p_task->>'target_kind',
    coalesce(array(select jsonb_array_elements_text(coalesce(p_task->'required_capabilities','[]'::jsonb))),'{}'),
    p_task->>'payload_sha256',coalesce(p_task->'payload','{}'::jsonb))
  on conflict(idempotency_key) do nothing returning * into t;
  if not found then select * into t from public.swarm_tasks where idempotency_key=p_task->>'idempotency_key';
    if t.payload_sha256<>p_task->>'payload_sha256' then raise exception 'IDEMPOTENCY_CONFLICT' using errcode='23505'; end if;
  end if;
  return jsonb_build_object('task_id',t.task_id,'status',t.status,'idempotency_key',t.idempotency_key);
end $$;

create or replace function public.claim_swarm_task(p_worker_id text,p_lease_ms integer default 90000)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare w public.swarm_workers%rowtype; t public.swarm_tasks%rowtype; token bigint;
begin
  if p_lease_ms<1000 or p_lease_ms>3600000 then raise exception 'INVALID_LEASE_DURATION' using errcode='22023'; end if;
  select * into w from public.swarm_workers where worker_id=p_worker_id for update;
  if not found or w.status in ('blocked','disabled') or w.last_heartbeat_at is null or w.last_heartbeat_at is null or w.last_heartbeat_at<now()-interval '90 seconds' then raise exception 'WORKER_NOT_LIVE' using errcode='P0002'; end if;
  if exists(select 1 from public.swarm_leases where worker_id=p_worker_id and released_at is null and lease_until>now()) then return null; end if;
  select * into t from public.swarm_tasks where status='queued' and target_kind=w.worker_kind
    and required_capabilities <@ w.capabilities order by created_at,task_id for update skip locked limit 1;
  if not found then return null; end if;
  update public.swarm_tasks set status='leased',assigned_worker_id=p_worker_id,lease_epoch=lease_epoch+1 where task_id=t.task_id returning * into t;
  token=t.lease_epoch;
  insert into public.swarm_leases(task_id,worker_id,fencing_token,lease_until)
    values(t.task_id,p_worker_id,token,now()+make_interval(secs=>p_lease_ms::double precision/1000))
  on conflict(task_id) do update set worker_id=excluded.worker_id,fencing_token=excluded.fencing_token,
    lease_until=excluded.lease_until,claimed_at=now(),released_at=null;
  update public.swarm_workers set status='running' where worker_id=p_worker_id;
  return jsonb_build_object('task_id',t.task_id,'worker_id',p_worker_id,'fencing_token',token,'lease_until',now()+make_interval(secs=>p_lease_ms::double precision/1000));
end $$;

create or replace function public.reclaim_stale_swarm(p_heartbeat_ttl_seconds integer default 90)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare reclaimed integer:=0; stale integer:=0;
begin
  if p_heartbeat_ttl_seconds<10 or p_heartbeat_ttl_seconds>3600 then raise exception 'INVALID_TTL' using errcode='22023'; end if;
  with expired as (
    update public.swarm_leases set released_at=now()
    where released_at is null and lease_until<=now()
    returning task_id,worker_id,fencing_token
  ), queued as (
    update public.swarm_tasks t set status='queued',assigned_worker_id=null
    from expired e where t.task_id=e.task_id and t.status='leased' and t.lease_epoch=e.fencing_token
    returning t.task_id
  ), released_workers as (
    update public.swarm_workers w set status='idle'
    from expired e where w.worker_id=e.worker_id and w.status='running'
      and w.last_heartbeat_at>=now()-make_interval(secs=>p_heartbeat_ttl_seconds)
    returning w.worker_id
  ) select count(*) into reclaimed from queued;
  update public.swarm_workers set status='stale' where status not in ('blocked','disabled') and
    (last_heartbeat_at is null or last_heartbeat_at<now()-make_interval(secs=>p_heartbeat_ttl_seconds));
  get diagnostics stale=row_count;
  return jsonb_build_object('reclaimed_tasks',reclaimed,'stale_workers',stale);
end $$;

create or replace function public.record_swarm_inference(p_event jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare w public.swarm_workers%rowtype; t public.swarm_tasks%rowtype; l public.swarm_leases%rowtype; e public.swarm_inference_counters%rowtype;
begin
  select * into w from public.swarm_workers where worker_id=p_event->>'worker_id';
  if not found or w.worker_kind<>'dots' or w.brain is distinct from p_event->>'brain' then raise exception 'INFERENCE_BRAIN_REJECTED' using errcode='42501'; end if;
  select * into t from public.swarm_tasks where task_id=(p_event->>'task_id')::uuid for update;
  if not found or t.status<>'leased' or t.assigned_worker_id<>w.worker_id then raise exception 'INFERENCE_TASK_REJECTED' using errcode='42501'; end if;
  select * into l from public.swarm_leases where task_id=t.task_id and worker_id=w.worker_id and released_at is null for update;
  if not found or l.fencing_token<>(p_event->>'fencing_token')::bigint or l.lease_until<=now() then raise exception 'INFERENCE_FENCE_REJECTED' using errcode='42501'; end if;
  insert into public.swarm_inference_counters(event_id,worker_id,task_id,fencing_token,brain,provider,model,input_tokens,output_tokens,output_sha256)
  values(p_event->>'event_id',w.worker_id,t.task_id,l.fencing_token,w.brain,p_event->>'provider',p_event->>'model',
    (p_event->>'input_tokens')::bigint,(p_event->>'output_tokens')::bigint,p_event->>'output_sha256') returning * into e;
  return jsonb_build_object('event_id',e.event_id,'calls',1,'brain',e.brain,'model',e.model,'provider',e.provider);
end $$;

create or replace function public.complete_swarm_task(p_task_id uuid,p_worker_id text,p_fencing_token bigint,p_receipt_hash text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare t public.swarm_tasks%rowtype; l public.swarm_leases%rowtype; w public.swarm_workers%rowtype;
begin
  select * into t from public.swarm_tasks where task_id=p_task_id for update;
  select * into l from public.swarm_leases where task_id=p_task_id and worker_id=p_worker_id and released_at is null for update;
  select * into w from public.swarm_workers where worker_id=p_worker_id for update;
  if t.task_id is null or l.task_id is null or w.worker_id is null or t.status<>'leased' or t.assigned_worker_id<>p_worker_id or l.fencing_token is distinct from p_fencing_token or l.lease_until<=now() then raise exception 'TASK_FENCE_REJECTED' using errcode='42501'; end if;
  if w.worker_kind='dots' and not exists(select 1 from public.swarm_inference_counters where task_id=p_task_id and worker_id=p_worker_id and fencing_token=p_fencing_token) then raise exception 'NAMED_INFERENCE_REQUIRED' using errcode='42501'; end if;
  update public.swarm_tasks set status='completed',completed_at=now() where task_id=p_task_id;
  update public.swarm_leases set released_at=now() where task_id=p_task_id and fencing_token=p_fencing_token;
  update public.swarm_workers set status='idle' where worker_id=p_worker_id and status not in ('blocked','disabled');
  if p_receipt_hash is not null then
    insert into public.swarm_receipt_links(receipt_hash,task_id,worker_id,fencing_token) values(p_receipt_hash,p_task_id,p_worker_id,p_fencing_token) on conflict(receipt_hash) do nothing;
    if not exists(select 1 from public.swarm_receipt_links where receipt_hash=p_receipt_hash and task_id=p_task_id and worker_id=p_worker_id and fencing_token=p_fencing_token) then raise exception 'RECEIPT_LINK_CONFLICT' using errcode='23505'; end if;
  end if;
  return jsonb_build_object('task_id',p_task_id,'status','completed','fencing_token',p_fencing_token,'receipt_hash',p_receipt_hash);
end $;

create or replace function public.link_swarm_receipt(p_link jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare l public.swarm_leases%rowtype;
begin
  select * into l from public.swarm_leases where task_id=(p_link->>'task_id')::uuid and worker_id=p_link->>'worker_id' and fencing_token=(p_link->>'fencing_token')::bigint and released_at is null for update;
  if not found or l.lease_until<=now() then raise exception 'RECEIPT_FENCE_REJECTED' using errcode='42501'; end if;
  insert into public.swarm_receipt_links(receipt_hash,task_id,worker_id,fencing_token,metadata)
  values(p_link->>'receipt_hash',l.task_id,l.worker_id,l.fencing_token,coalesce(p_link->'metadata','{}'::jsonb))
  on conflict(receipt_hash) do nothing;
  if not exists(select 1 from public.swarm_receipt_links where receipt_hash=p_link->>'receipt_hash' and task_id=l.task_id and worker_id=l.worker_id and fencing_token=l.fencing_token) then raise exception 'RECEIPT_LINK_CONFLICT' using errcode='23505'; end if;
  return jsonb_build_object('receipt_hash',p_link->>'receipt_hash','linked',true);
end $$;

do $$ declare f text; begin
  foreach f in array array['register_swarm_worker(jsonb)','heartbeat_swarm_worker(text,timestamptz,jsonb)','create_swarm_task(jsonb)','claim_swarm_task(text,integer)','reclaim_stale_swarm(integer)','record_swarm_inference(jsonb)','complete_swarm_task(uuid,text,bigint,text)','link_swarm_receipt(jsonb)'] loop
    execute 'revoke all on function public.'||f||' from public,anon,authenticated';
    execute 'grant execute on function public.'||f||' to service_role';
  end loop;
end $$;


-- A single durable admission slot enforces the ZDH concurrency-one inference boundary.
create table if not exists public.swarm_inference_slots (
  slot_key smallint primary key default 1 check(slot_key=1),
  worker_id text not null references public.swarm_workers(worker_id),
  task_id uuid not null references public.swarm_tasks(task_id),
  fencing_token bigint not null,
  lease_until timestamptz not null,
  started_at timestamptz not null default now()
);
alter table public.swarm_inference_slots enable row level security;
drop policy if exists swarm_inference_slots_service_role on public.swarm_inference_slots;
create policy swarm_inference_slots_service_role on public.swarm_inference_slots for all to service_role using(true) with check(true);
revoke all on public.swarm_inference_slots from anon,authenticated;
grant select,insert,update,delete on public.swarm_inference_slots to service_role;

create or replace function public.begin_swarm_inference(p_worker_id text,p_task_id uuid,p_fencing_token bigint)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare w public.swarm_workers%rowtype; t public.swarm_tasks%rowtype; l public.swarm_leases%rowtype; inserted smallint;
begin
  select * into w from public.swarm_workers where worker_id=p_worker_id;
  select * into t from public.swarm_tasks where task_id=p_task_id;
  select * into l from public.swarm_leases where task_id=p_task_id and worker_id=p_worker_id and released_at is null;
  if w.worker_id is null or w.worker_kind<>'dots' or t.task_id is null or t.status<>'leased'
    or t.assigned_worker_id<>p_worker_id or l.task_id is null or l.fencing_token<>p_fencing_token or l.lease_until<=now()
    or w.last_heartbeat_at<now()-interval '90 seconds' then
    raise exception 'INFERENCE_ADMISSION_FENCE_REJECTED' using errcode='42501';
  end if;
  delete from public.swarm_inference_slots where lease_until<=now();
  insert into public.swarm_inference_slots(slot_key,worker_id,task_id,fencing_token,lease_until)
    values(1,p_worker_id,p_task_id,p_fencing_token,l.lease_until)
    on conflict(slot_key) do nothing returning slot_key into inserted;
  return jsonb_build_object('admitted',coalesce(inserted=1,false),'concurrency_limit',1,'worker_id',p_worker_id,'task_id',p_task_id);
end $$;

create or replace function public.abort_swarm_inference(p_worker_id text,p_task_id uuid,p_fencing_token bigint)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare n integer;
begin
  delete from public.swarm_inference_slots where slot_key=1 and worker_id=p_worker_id and task_id=p_task_id and fencing_token=p_fencing_token;
  get diagnostics n=row_count;
  return jsonb_build_object('released',n=1);
end $$;

create or replace function public.consume_swarm_inference_slot()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare slot public.swarm_inference_slots%rowtype;
begin
  select * into slot from public.swarm_inference_slots where slot_key=1 for update;
  if slot.slot_key is null or slot.worker_id<>new.worker_id or slot.task_id<>new.task_id
    or slot.fencing_token<>new.fencing_token or slot.lease_until<=now() then
    raise exception 'INFERENCE_SLOT_REQUIRED' using errcode='42501';
  end if;
  delete from public.swarm_inference_slots where slot_key=1;
  return new;
end $$;
drop trigger if exists swarm_inference_slot_guard on public.swarm_inference_counters;
create trigger swarm_inference_slot_guard before insert on public.swarm_inference_counters
for each row execute function public.consume_swarm_inference_slot();

revoke all on function public.begin_swarm_inference(text,uuid,bigint) from public,anon,authenticated;
revoke all on function public.abort_swarm_inference(text,uuid,bigint) from public,anon,authenticated;
grant execute on function public.begin_swarm_inference(text,uuid,bigint) to service_role;
grant execute on function public.abort_swarm_inference(text,uuid,bigint) to service_role;

-- Extend periodic reclaim to release abandoned singleton inference admission.
create or replace function public.reclaim_stale_swarm(p_heartbeat_ttl_seconds integer default 90)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare reclaimed integer:=0; stale integer:=0;
begin
  if p_heartbeat_ttl_seconds<10 or p_heartbeat_ttl_seconds>3600 then raise exception 'INVALID_TTL' using errcode='22023'; end if;
  delete from public.swarm_inference_slots where lease_until<=now();
  with expired as (
    update public.swarm_leases set released_at=now()
    where released_at is null and lease_until<=now()
    returning task_id,worker_id,fencing_token
  ), queued as (
    update public.swarm_tasks t set status='queued',assigned_worker_id=null
    from expired e where t.task_id=e.task_id and t.status='leased' and t.lease_epoch=e.fencing_token
    returning t.task_id
  ), released_workers as (
    update public.swarm_workers w set status='idle'
    from expired e where w.worker_id=e.worker_id and w.status='running'
      and w.last_heartbeat_at>=now()-make_interval(secs=>p_heartbeat_ttl_seconds)
    returning w.worker_id
  ) select count(*) into reclaimed from queued;
  update public.swarm_workers set status='stale' where status not in ('blocked','disabled') and
    (last_heartbeat_at is null or last_heartbeat_at<now()-make_interval(secs=>p_heartbeat_ttl_seconds));
  get diagnostics stale=row_count;
  return jsonb_build_object('reclaimed_tasks',reclaimed,'stale_workers',stale);
end $$;
