create extension if not exists pgcrypto;

create table if not exists public.receipt_chains (
  id bigint generated always as identity primary key,
  repo text not null,
  branch text not null,
  head_seq bigint not null default 0,
  head_hash text not null default 'GENESIS',
  updated_at timestamptz not null default now(),
  unique(repo, branch)
);

create table if not exists public.receipts (
  id bigint generated always as identity primary key,
  repo text not null,
  branch text not null,
  seq bigint not null,
  receipt_hash text not null,
  prev_hash text not null,
  timestamp_utc timestamptz not null,
  green boolean not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  unique(repo, branch, seq),
  unique(repo, branch, receipt_hash)
);

create table if not exists public.receipt_events (
  id bigint generated always as identity primary key,
  repo text not null,
  branch text not null,
  receipt_hash text not null,
  event text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.receipt_idempotency (
  id bigint generated always as identity primary key,
  repo text not null,
  branch text not null,
  idempotency_key text not null,
  receipt_hash text not null,
  response jsonb not null,
  created_at timestamptz not null default now(),
  unique(repo, branch, idempotency_key)
);

alter table public.receipt_chains enable row level security;
alter table public.receipts enable row level security;
alter table public.receipt_events enable row level security;
alter table public.receipt_idempotency enable row level security;

revoke all on public.receipt_chains, public.receipts, public.receipt_events, public.receipt_idempotency from anon, authenticated;
grant select on public.receipt_chains, public.receipts to service_role;
grant insert, update, select on public.receipt_chains to service_role;
grant insert, select on public.receipts, public.receipt_events, public.receipt_idempotency to service_role;
grant usage, select on all sequences in schema public to service_role;

create or replace function public.insert_receipt(p_receipt jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_repo text := p_receipt->>'repo';
  v_branch text := p_receipt->>'branch';
  v_hash text := p_receipt->>'receipt_hash';
  v_prev text := p_receipt->>'prev_hash';
  v_seq bigint := (p_receipt->>'seq')::bigint;
  v_head receipt_chains%rowtype;
  v_existing receipts%rowtype;
begin
  if v_repo <> 'HeavenzFire/HeavenzFire' or v_branch is null or v_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_RECEIPT' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_repo || '|' || v_branch, 0));
  insert into receipt_chains(repo,branch) values(v_repo,v_branch)
    on conflict(repo,branch) do nothing;
  select * into v_head from receipt_chains where repo=v_repo and branch=v_branch for update;
  select * into v_existing from receipts where repo=v_repo and branch=v_branch and receipt_hash=v_hash;
  if found then
    return jsonb_build_object('status','duplicate','receipt_hash',v_hash,'seq',v_existing.seq);
  end if;
  if v_seq <> v_head.head_seq + 1 or v_prev <> v_head.head_hash then
    raise exception 'CHAIN_CONFLICT' using errcode='40001';
  end if;
  insert into receipts(repo,branch,seq,receipt_hash,prev_hash,timestamp_utc,green,payload)
    values(v_repo,v_branch,v_seq,v_hash,v_prev,(p_receipt->>'timestamp_utc')::timestamptz,
      coalesce((p_receipt->>'green')::boolean,false),p_receipt);
  update receipt_chains set head_seq=v_seq,head_hash=v_hash,updated_at=now()
    where repo=v_repo and branch=v_branch;
  insert into receipt_events(repo,branch,receipt_hash,event)
    values(v_repo,v_branch,v_hash,'inserted');
  insert into receipt_idempotency(repo,branch,idempotency_key,receipt_hash,response)
    values(v_repo,v_branch,v_hash,v_hash,jsonb_build_object('status','inserted','seq',v_seq));
  return jsonb_build_object('status','inserted','receipt_hash',v_hash,'seq',v_seq);
end;
$$;

revoke all on function public.insert_receipt(jsonb) from public, anon, authenticated;
grant execute on function public.insert_receipt(jsonb) to service_role;
