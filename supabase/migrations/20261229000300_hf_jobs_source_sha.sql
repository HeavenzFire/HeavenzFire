-- Add immutable source provenance to the job ledger. Branch-only; not applied remotely.
begin;
alter table public.hf_jobs
  add column if not exists source_sha text;
alter table public.hf_jobs
  add constraint hf_jobs_source_sha_format
  check (source_sha is null or source_sha ~ '^[a-f0-9]{40}$');
commit;
