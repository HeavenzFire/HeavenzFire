-- HeavenzFire cloud ledger mirror. Branch-only migration; NOT applied to Supabase.
-- Local ZDH append-only evidence remains authoritative while offline or while
-- the Supabase Free project is paused. This schema is a sync target, not a queue.

begin;

create table if not exists public.hf_jobs (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete restrict,
  local_job_id text not null,
  idempotency_key text not null,
  execution_mode text not null check (execution_mode in ('offline', 'online', 'hybrid')),
  state text not null check (state in ('queued', 'running', 'succeeded', 'failed', 'blocked')),
  provider text,
  model text,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  execution_started_at timestamptz,
  completed_at timestamptz,
  evidence_source text not null default 'zdh-local-ledger'
    check (evidence_source in ('zdh-local-ledger', 'github-actions')),
  unique (owner_id, local_job_id),
  unique (owner_id, idempotency_key),
  unique (id, owner_id),
  check (updated_at >= created_at),
  check (
    (state = 'queued' and execution_started_at is null and completed_at is null)
    or (state = 'running' and execution_started_at is not null and completed_at is null)
    or (state in ('succeeded', 'failed', 'blocked') and completed_at is not null)
  )
);

create index if not exists hf_jobs_owner_created_idx
  on public.hf_jobs (owner_id, created_at desc);

create table if not exists public.hf_inference_receipts (
  id uuid primary key,
  job_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete restrict,
  inference_sequence integer not null check (inference_sequence > 0),
  provider text not null,
  model text not null,
  execution_mode text not null check (execution_mode in ('offline', 'online', 'hybrid')),
  evidence_class text not null check (evidence_class in ('actual', 'simulated')),
  status text not null check (status in ('succeeded', 'failed', 'abstained')),
  provider_request_id text,
  started_at timestamptz not null,
  completed_at timestamptz not null,
  duration_ms integer not null check (duration_ms >= 0),
  output_bytes integer not null check (output_bytes >= 0),
  response_sha256 text not null check (response_sha256 ~ '^[a-f0-9]{64}$'),
  receipt_sha256 text not null check (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  unique (job_id, inference_sequence),
  foreign key (job_id, owner_id) references public.hf_jobs(id, owner_id) on delete restrict,
  check (completed_at >= started_at),
  check (evidence_class <> 'actual' or status <> 'succeeded' or provider_request_id is not null)
);

create index if not exists hf_receipts_owner_created_idx
  on public.hf_inference_receipts (owner_id, created_at desc);
create index if not exists hf_receipts_job_idx
  on public.hf_inference_receipts (job_id, inference_sequence);

alter table public.hf_jobs enable row level security;
alter table public.hf_inference_receipts enable row level security;

drop policy if exists hf_jobs_owner_select on public.hf_jobs;
create policy hf_jobs_owner_select
  on public.hf_jobs for select to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists hf_receipts_owner_select on public.hf_inference_receipts;
create policy hf_receipts_owner_select
  on public.hf_inference_receipts for select to authenticated
  using (owner_id = (select auth.uid()));

revoke all on public.hf_jobs from anon, authenticated;
revoke all on public.hf_inference_receipts from anon, authenticated;
grant select on public.hf_jobs to authenticated;
grant select on public.hf_inference_receipts to authenticated;
revoke delete, truncate, references, trigger on public.hf_jobs from service_role;
grant select, insert, update on public.hf_jobs to service_role;
revoke update, delete, truncate, references, trigger on public.hf_inference_receipts from service_role;
grant select, insert on public.hf_inference_receipts to service_role;

commit;
