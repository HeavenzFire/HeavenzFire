\set ON_ERROR_STOP on
BEGIN;
INSERT INTO fleet_workers(worker_id,pool,build_digest,protocol_version,credential_hash)
VALUES ('fleet-schema-test','ci','sha256:test-build',1,digest('non-secret-fixture','sha256'));
INSERT INTO fleet_tasks(task_kind,schema_version,payload,input_sha256)
VALUES ('fixture.echo',1,'{"value":"hello"}'::jsonb,digest('{"value":"hello"}','sha256'));
DO $$
DECLARE c record; v_expiry timestamptz; v_state text; v_owner text;
BEGIN
  SELECT * INTO c FROM fleet_claim_task('fleet-schema-test',90);
  IF c.task_id IS NULL OR c.fence <> 1 OR c.attempt <> 1 THEN RAISE EXCEPTION 'claim_invariant_failed'; END IF;
  PERFORM fleet_start_task(c.task_id,'fleet-schema-test',c.lease_id,c.fence);
  SELECT fleet_heartbeat_task(c.task_id,'fleet-schema-test',c.lease_id,c.fence,1,
    '00000000-0000-0000-0000-000000000001'::uuid,90) INTO v_expiry;
  IF v_expiry <= clock_timestamp() THEN RAISE EXCEPTION 'heartbeat_expiry_not_future'; END IF;
  BEGIN
    PERFORM fleet_start_task(c.task_id,'fleet-schema-test',c.lease_id,c.fence - 1);
    RAISE EXCEPTION 'stale_fence_was_accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'stale_fence_was_accepted' THEN RAISE; END IF;
  END;
  UPDATE fleet_tasks SET lease_expires_at = clock_timestamp() - interval '1 second' WHERE task_id = c.task_id;
  PERFORM fleet_reap_expired();
  SELECT state INTO v_state FROM fleet_tasks WHERE task_id = c.task_id;
  SELECT worker_id INTO v_owner FROM fleet_events WHERE task_id = c.task_id AND event_type = 'lease_expired' ORDER BY event_id DESC LIMIT 1;
  IF v_state <> 'queued' OR v_owner <> 'fleet-schema-test' THEN RAISE EXCEPTION 'expiry_requeue_or_owner_evidence_failed'; END IF;
END;
$$;
ROLLBACK;
