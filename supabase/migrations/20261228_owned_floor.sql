create table if not exists public.owned_floor_dispatch_requests (
  request_id uuid primary key,
  claimed_at timestamptz not null default now()
);

create table if not exists public.owned_floor_inference_receipts (
  receipt_id uuid primary key,
  request_id uuid not null references public.owned_floor_dispatch_requests(request_id),
  agent_id text not null,
  role text not null,
  provider text not null,
  model text not null,
  status text not null check (status in ('completed','abstained','failed')),
  started_at timestamptz not null,
  completed_at timestamptz not null,
  latency_ms bigint not null check (latency_ms >= 0),
  inference_count integer not null check (inference_count = 1),
  prompt_sha256 text not null check (prompt_sha256 ~ '^[a-f0-9]{64}$'),
  output_sha256 text not null check (output_sha256 ~ '^[a-f0-9]{64}$'),
  host_id text not null,
  readback_verified boolean not null default false,
  inserted_at timestamptz not null default now()
);

alter table public.owned_floor_dispatch_requests enable row level security;
alter table public.owned_floor_inference_receipts enable row level security;
revoke all on public.owned_floor_dispatch_requests from anon, authenticated;
revoke all on public.owned_floor_inference_receipts from anon, authenticated;
grant select, insert on public.owned_floor_dispatch_requests to service_role;
grant select, insert on public.owned_floor_inference_receipts to service_role;

create or replace function public.claim_dispatch(p_request_id uuid)
returns boolean language plpgsql security definer set search_path = public
as $$
declare inserted_count integer;
begin
  insert into public.owned_floor_dispatch_requests(request_id) values (p_request_id)
  on conflict (request_id) do nothing;
  get diagnostics inserted_count = row_count;
  return inserted_count = 1;
end;
$$;

create or replace function public.record_inference_receipt(p_receipt jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare saved public.owned_floor_inference_receipts%rowtype;
begin
  insert into public.owned_floor_inference_receipts (
    receipt_id, request_id, agent_id, role, provider, model, status,
    started_at, completed_at, latency_ms, inference_count,
    prompt_sha256, output_sha256, host_id, readback_verified
  ) values (
    (p_receipt->>'receipt_id')::uuid, (p_receipt->>'request_id')::uuid,
    p_receipt->>'agent_id', p_receipt->>'role', p_receipt->>'provider',
    p_receipt->>'model', p_receipt->>'status',
    (p_receipt->>'started_at')::timestamptz, (p_receipt->>'completed_at')::timestamptz,
    (p_receipt->>'latency_ms')::bigint, (p_receipt->>'inference_count')::integer,
    p_receipt->>'prompt_sha256', p_receipt->>'output_sha256',
    p_receipt->>'host_id', false
  ) on conflict (receipt_id) do nothing;
  select * into saved from public.owned_floor_inference_receipts
  where receipt_id = (p_receipt->>'receipt_id')::uuid;
  if not found then raise exception 'receipt_write_readback_failed'; end if;
  update public.owned_floor_inference_receipts set readback_verified = true
  where receipt_id = saved.receipt_id returning * into saved;
  return to_jsonb(saved);
end;
$$;

revoke all on function public.claim_dispatch(uuid) from public, anon, authenticated;
revoke all on function public.record_inference_receipt(jsonb) from public, anon, authenticated;
grant execute on function public.claim_dispatch(uuid) to service_role;
grant execute on function public.record_inference_receipt(jsonb) to service_role;
