-- HeavenzFire Fleet Control Plane schema v1
-- PostgreSQL 15+; requires pgcrypto. Apply with a migration role, never a worker role.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS fleet_workers (
  worker_id text PRIMARY KEY,
  pool text NOT NULL,
  build_digest text NOT NULL,
  protocol_version integer NOT NULL CHECK (protocol_version > 0),
  credential_hash bytea NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  last_heartbeat_at timestamptz,
  heartbeat_seq bigint NOT NULL DEFAULT 0 CHECK (heartbeat_seq >= 0),
  boot_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS fleet_tasks (
  task_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_kind text NOT NULL,
  schema_version integer NOT NULL CHECK (schema_version > 0),
  payload jsonb NOT NULL,
  input_sha256 bytea NOT NULL CHECK (octet_length(input_sha256) = 32),
  state text NOT NULL DEFAULT 'queued'
    CHECK (state IN ('queued','leased','running','submitted','verified','rejected','abstained','cancelled','dead_letter')),
  priority integer NOT NULL DEFAULT 0,
  attempt integer NOT NULL DEFAULT 0 CHECK (attempt >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 50),
  fence bigint NOT NULL DEFAULT 0 CHECK (fence >= 0),
  lease_id uuid,
  lease_owner text REFERENCES fleet_workers(worker_id),
  lease_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((state IN ('leased','running','submitted')) =
    (lease_id IS NOT NULL AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS fleet_tasks_claim_idx
  ON fleet_tasks (priority DESC, created_at ASC)
  WHERE fleet_tasks.state = 'queued' AND fleet_tasks.attempt < fleet_tasks.max_attempts;
CREATE INDEX IF NOT EXISTS fleet_tasks_expiry_idx
  ON fleet_tasks (lease_expires_at)
  WHERE state IN ('leased','running','submitted');

CREATE TABLE IF NOT EXISTS fleet_events (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id uuid REFERENCES fleet_tasks(task_id),
  worker_id text REFERENCES fleet_workers(worker_id),
  event_type text NOT NULL,
  fence bigint NOT NULL DEFAULT 0,
  event_body jsonb NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS fleet_events_task_idx ON fleet_events(task_id, event_id);

CREATE TABLE IF NOT EXISTS fleet_submissions (
  submission_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES fleet_tasks(task_id),
  worker_id text NOT NULL REFERENCES fleet_workers(worker_id),
  fence bigint NOT NULL,
  input_sha256 bytea NOT NULL CHECK (octet_length(input_sha256) = 32),
  output_sha256 bytea NOT NULL CHECK (octet_length(output_sha256) = 32),
  result jsonb NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(task_id, fence)
);

CREATE TABLE IF NOT EXISTS fleet_verifications (
  verification_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL REFERENCES fleet_submissions(submission_id),
  verifier_worker_id text REFERENCES fleet_workers(worker_id),
  decision text NOT NULL CHECK (decision IN ('PASS','FAIL','ABSTAIN')),
  policy_version text NOT NULL,
  evidence jsonb NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Atomic exclusive claim. The API must authenticate worker_id before calling.
CREATE OR REPLACE FUNCTION fleet_claim_task(p_worker_id text, p_lease_seconds integer DEFAULT 90)
RETURNS TABLE (
  task_id uuid, task_kind text, schema_version integer, payload jsonb,
  input_sha256_hex text, lease_id uuid, fence bigint, attempt integer,
  lease_expires_at timestamptz
)
LANGUAGE plpgsql
AS $$
DECLARE
  v_task fleet_tasks%ROWTYPE;
  v_lease uuid := gen_random_uuid();
BEGIN
  IF p_lease_seconds < 15 OR p_lease_seconds > 300 THEN
    RAISE EXCEPTION 'lease_duration_out_of_range';
  END IF;

  PERFORM 1 FROM fleet_workers
   WHERE worker_id = p_worker_id AND enabled = true
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'worker_not_enabled'; END IF;

  SELECT ft.* INTO v_task FROM fleet_tasks AS ft
   WHERE ft.state = 'queued' AND ft.attempt < ft.max_attempts
   ORDER BY ft.priority DESC, ft.created_at ASC
   FOR UPDATE OF ft SKIP LOCKED LIMIT 1;
  IF NOT FOUND THEN RETURN; END IF;

  UPDATE fleet_tasks
     SET state = 'leased', attempt = fleet_tasks.attempt + 1, fence = fleet_tasks.fence + 1,
         lease_id = v_lease, lease_owner = p_worker_id,
         lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds),
         updated_at = clock_timestamp()
   WHERE fleet_tasks.task_id = v_task.task_id
   RETURNING * INTO v_task;

  INSERT INTO fleet_events(task_id, worker_id, event_type, fence, event_body)
  VALUES (v_task.task_id, p_worker_id, 'lease_issued', v_task.fence,
          jsonb_build_object('attempt',v_task.attempt,'lease_seconds',p_lease_seconds));

  RETURN QUERY SELECT v_task.task_id, v_task.task_kind, v_task.schema_version,
    v_task.payload, encode(v_task.input_sha256,'hex'), v_task.lease_id,
    v_task.fence, v_task.attempt, v_task.lease_expires_at;
END;
$$;

-- Scheduler invokes periodically. Expired attempts are safely re-queued or dead-lettered.
-- Heartbeat and task start are fenced by the complete lease tuple.
CREATE OR REPLACE FUNCTION fleet_heartbeat_task(
  p_task_id uuid, p_worker_id text, p_lease_id uuid, p_fence bigint,
  p_heartbeat_seq bigint, p_boot_id uuid, p_lease_seconds integer DEFAULT 90
)
RETURNS timestamptz
LANGUAGE plpgsql
AS $$
DECLARE v_expiry timestamptz;
BEGIN
  IF p_lease_seconds < 15 OR p_lease_seconds > 300 THEN
    RAISE EXCEPTION 'lease_duration_out_of_range';
  END IF;
  UPDATE fleet_workers
     SET last_heartbeat_at = clock_timestamp(),
         heartbeat_seq = GREATEST(heartbeat_seq + 1, p_heartbeat_seq),
         boot_id = p_boot_id
   WHERE worker_id = p_worker_id AND enabled = true
     AND p_heartbeat_seq > heartbeat_seq;
  IF NOT FOUND THEN RAISE EXCEPTION 'worker_heartbeat_rejected'; END IF;

  UPDATE fleet_tasks
     SET lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds),
         updated_at = clock_timestamp()
   WHERE task_id = p_task_id AND lease_owner = p_worker_id
     AND lease_id = p_lease_id AND fence = p_fence
     AND state IN ('leased','running')
     AND lease_expires_at > clock_timestamp()
   RETURNING lease_expires_at INTO v_expiry;
  IF NOT FOUND THEN RAISE EXCEPTION 'stale_or_expired_lease'; END IF;

  INSERT INTO fleet_events(task_id, worker_id, event_type, fence, event_body)
  VALUES (p_task_id, p_worker_id, 'heartbeat', p_fence,
          jsonb_build_object('lease_seconds',p_lease_seconds));
  RETURN v_expiry;
END;
$$;

CREATE OR REPLACE FUNCTION fleet_start_task(
  p_task_id uuid, p_worker_id text, p_lease_id uuid, p_fence bigint
)
RETURNS boolean
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE fleet_tasks
     SET state = 'running', updated_at = clock_timestamp()
   WHERE task_id = p_task_id AND lease_owner = p_worker_id
     AND lease_id = p_lease_id AND fence = p_fence
     AND state = 'leased' AND lease_expires_at > clock_timestamp();
  IF NOT FOUND THEN RAISE EXCEPTION 'stale_or_expired_lease'; END IF;
  INSERT INTO fleet_events(task_id, worker_id, event_type, fence, event_body)
  VALUES (p_task_id, p_worker_id, 'task_started', p_fence, '{}'::jsonb);
  RETURN true;
END;
$$;

-- Scheduler invokes periodically. Preserve the previous owner in the event.
CREATE OR REPLACE FUNCTION fleet_reap_expired()
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE v_count integer;
BEGIN
  WITH expired AS (
    SELECT task_id, lease_owner, fence
      FROM fleet_tasks
     WHERE state IN ('leased','running','submitted')
       AND lease_expires_at <= clock_timestamp()
     FOR UPDATE SKIP LOCKED
  ), changed AS (
    UPDATE fleet_tasks t
       SET state = CASE WHEN t.attempt >= t.max_attempts THEN 'dead_letter' ELSE 'queued' END,
           lease_id = NULL, lease_owner = NULL, lease_expires_at = NULL,
           updated_at = clock_timestamp()
      FROM expired e
     WHERE t.task_id = e.task_id
     RETURNING t.task_id, e.lease_owner AS prior_owner, t.fence, t.state
  )
  INSERT INTO fleet_events(task_id, worker_id, event_type, fence, event_body)
  SELECT task_id, prior_owner, 'lease_expired', fence,
         jsonb_build_object('next_state',state)
    FROM changed;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- Restrict execution to explicitly granted API/scheduler roles.
REVOKE ALL ON FUNCTION fleet_claim_task(text,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION fleet_heartbeat_task(uuid,text,uuid,bigint,bigint,uuid,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION fleet_start_task(uuid,text,uuid,bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION fleet_reap_expired() FROM PUBLIC;
