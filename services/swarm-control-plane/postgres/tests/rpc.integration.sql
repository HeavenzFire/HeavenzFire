\set ON_ERROR_STOP on
-- Run after 001_receipts.sql then 002_swarm_control_plane_v2.sql.
do $$
begin
  if to_regprocedure('public.insert_receipt(jsonb)') is null then
    raise exception 'migration 001 receipt RPC missing';
  end if;
  if to_regprocedure('public.claim_swarm_task(text,integer)') is null
     or to_regprocedure('public.heartbeat_swarm_worker(text,timestamp with time zone,jsonb)') is null
     or to_regprocedure('public.reclaim_stale_swarm(integer)') is null
     or to_regprocedure('public.link_swarm_receipt(jsonb)') is null then
    raise exception 'migration 002 RPC missing';
  end if;
end
$$;

set role service_role;

do $$
declare
  v jsonb;
  lease1 jsonb;
  lease2 jsonb;
  stale_task uuid;
  dots_task uuid;
  token1 bigint;
  token2 bigint;
  receipt_hash text := repeat('a',64);
begin
  -- Registration + heartbeat upsert sequence.
  perform public.register_swarm_worker(jsonb_build_object(
    'worker_id','it-service-a','worker_kind','service','role','integration-test',
    'capabilities',jsonb_build_array('test')));
  v := public.heartbeat_swarm_worker('it-service-a',now(),'{"source":"integration"}'::jsonb);
  v := public.heartbeat_swarm_worker('it-service-a',now(),'{"source":"integration"}'::jsonb);
  if (v->>'sequence')::integer <> 2 then raise exception 'heartbeat sequence did not increment'; end if;
  raise notice 'PASS heartbeat upsert sequence=2';

  -- Live lease, idempotent receipt link, and completion under current fence.
  v := public.create_swarm_task(jsonb_build_object(
    'idempotency_key','it-live-task','target_kind','service',
    'payload_sha256',repeat('1',64),'payload','{"case":"live"}'::jsonb));
  lease1 := public.claim_swarm_task('it-service-a',5000);
  if lease1 is null then raise exception 'expected service lease'; end if;
  v := public.link_swarm_receipt(jsonb_build_object(
    'task_id',lease1->>'task_id','worker_id','it-service-a',
    'fencing_token',lease1->>'fencing_token','receipt_hash',receipt_hash));
  v := public.link_swarm_receipt(jsonb_build_object(
    'task_id',lease1->>'task_id','worker_id','it-service-a',
    'fencing_token',lease1->>'fencing_token','receipt_hash',receipt_hash));
  v := public.complete_swarm_task((lease1->>'task_id')::uuid,'it-service-a',
    (lease1->>'fencing_token')::bigint,receipt_hash);
  if v->>'status' <> 'completed' then raise exception 'completion failed'; end if;
  raise notice 'PASS live claim + receipt link + completion';

  -- Expiry requeues work, old fence is rejected, and the next lease epoch advances.
  v := public.create_swarm_task(jsonb_build_object(
    'idempotency_key','it-stale-task','target_kind','service',
    'payload_sha256',repeat('2',64),'payload','{"case":"stale"}'::jsonb));
  lease1 := public.claim_swarm_task('it-service-a',1000);
  if lease1 is null then raise exception 'expected stale-test lease'; end if;
  stale_task := (lease1->>'task_id')::uuid;
  token1 := (lease1->>'fencing_token')::bigint;
  perform pg_sleep(1.15);
  v := public.reclaim_stale_swarm(90);
  if (v->>'reclaimed_tasks')::integer <> 1 then raise exception 'expired task was not reclaimed: %',v; end if;
  begin
    perform public.complete_swarm_task(stale_task,'it-service-a',token1,null);
    raise exception 'old fencing token unexpectedly completed';
  exception when sqlstate '42501' then
    null;
  end;
  lease2 := public.claim_swarm_task('it-service-a',5000);
  if lease2 is null then raise exception 'reclaimed task was not claimable'; end if;
  token2 := (lease2->>'fencing_token')::bigint;
  if token2 <= token1 then raise exception 'fencing token did not advance'; end if;
  begin
    perform public.link_swarm_receipt(jsonb_build_object(
      'task_id',stale_task,'worker_id','it-service-a',
      'fencing_token',token1,'receipt_hash',repeat('b',64)));
    raise exception 'stale receipt link unexpectedly accepted';
  exception when sqlstate '42501' then
    null;
  end;
  perform public.link_swarm_receipt(jsonb_build_object(
    'task_id',stale_task,'worker_id','it-service-a',
    'fencing_token',token2,'receipt_hash',repeat('c',64)));
  raise notice 'PASS stale reclaim + stale fence rejection + monotonic epoch + live receipt link';

  -- Named Dots inference must pass the durable admission slot before recording.
  perform public.register_swarm_worker(jsonb_build_object(
    'worker_id','it-dots-a','worker_kind','dots','role','integration-test',
    'brain','test-brain','provider','ollama','model','test-model',
    'capabilities',jsonb_build_array('test')));
  perform public.heartbeat_swarm_worker('it-dots-a',now(),'{}'::jsonb);
  v := public.create_swarm_task(jsonb_build_object(
    'idempotency_key','it-dots-task','target_kind','dots',
    'payload_sha256',repeat('3',64),'payload','{"case":"dots"}'::jsonb));
  lease1 := public.claim_swarm_task('it-dots-a',5000);
  dots_task := (lease1->>'task_id')::uuid;
  v := public.begin_swarm_inference('it-dots-a',dots_task,(lease1->>'fencing_token')::bigint);
  if (v->>'admitted')::boolean is not true then raise exception 'inference slot not admitted'; end if;
  v := public.record_swarm_inference(jsonb_build_object(
    'event_id','it-inference-1','worker_id','it-dots-a','task_id',dots_task,
    'fencing_token',lease1->>'fencing_token','brain','test-brain',
    'provider','ollama','model','test-model','input_tokens',5,'output_tokens',7,
    'output_sha256',repeat('4',64)));
  if (v->>'calls')::integer <> 1 then raise exception 'inference counter missing'; end if;
  v := public.complete_swarm_task(dots_task,'it-dots-a',
    (lease1->>'fencing_token')::bigint,null);
  raise notice 'PASS named inference admission + event + fenced Dots completion';

  -- Two independent service workers compete for exactly one queued task.
  perform public.register_swarm_worker(jsonb_build_object(
    'worker_id','it-race-a','worker_kind','service','role','integration-test'));
  perform public.register_swarm_worker(jsonb_build_object(
    'worker_id','it-race-b','worker_kind','service','role','integration-test'));
  perform public.heartbeat_swarm_worker('it-race-a',now(),'{}'::jsonb);
  perform public.heartbeat_swarm_worker('it-race-b',now(),'{}'::jsonb);
  perform public.create_swarm_task(jsonb_build_object(
    'idempotency_key','it-race-task','target_kind','service',
    'payload_sha256',repeat('5',64),'payload','{"case":"concurrent-claim"}'::jsonb));
  raise notice 'READY concurrent claim race fixture';
end
$$;

reset role;
