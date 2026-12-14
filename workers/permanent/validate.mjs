import { assertLoopbackControlPlane, assertOwnedOrigin, DEFAULT_CONTROL_PLANE, TASK_SCHEMA } from './policy.mjs';
assertLoopbackControlPlane(DEFAULT_CONTROL_PLANE);
assertOwnedOrigin('https://services.heavenzfire.example', ['https://services.heavenzfire.example']);
if (TASK_SCHEMA !== 'heavenzfire.worker-task.v1') throw new Error('task_schema_mismatch');
console.log('W4-11 policy smoke validation passed (policy only; no deployment asserted).');
