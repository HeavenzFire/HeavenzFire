-- Keep job identity/provenance immutable after idempotent insert. Branch-only; not applied remotely.
begin;
revoke update, delete, truncate, references, trigger on public.hf_jobs from service_role;
grant select, insert on public.hf_jobs to service_role;
commit;
