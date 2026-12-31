const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const workflow = fs.readFileSync('.github/workflows/gemini-online-swarm.yml', 'utf8');

test('push runs only the no-spend workflow contract job', () => {
  assert.match(workflow, /push:\s*\n\s*branches: \[hardbake\/local-orchestrator-dots\]/);
  assert.match(workflow, /contract:\s*\n\s*runs-on: ubuntu-latest/);
  assert.match(workflow, /node --test scripts\/gemini-online-swarm\.workflow\.test\.cjs/);
  assert.match(workflow, /plan:\s*\n\s*if: \$\{\{ github\.event_name == 'workflow_dispatch' \}\}/);
});

test('live inference requires manual dispatch and explicit approval', () => {
  assert.match(workflow, /github\.event_name == 'workflow_dispatch' && inputs\.approve_live_inference == true/);
  assert.match(workflow, /dispatch-denied:\s*\n\s*if: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.approve_live_inference != true \}\}/);
  assert.match(workflow, /GEMINI_API_KEY: \$\{\{ secrets\.GEMINI_API_KEY \}\}/);
  assert.match(workflow, /budget_usd/);
});

test('WAL and DLQ writers append actual JSONL newlines', () => {
  assert.equal((workflow.match(/JSON\.stringify\(row\)\+'\\n'/g) || []).length, 2);
  assert.equal((workflow.match(/JSON\.stringify\(row\)\+'\\\\n'/g) || []).length, 0);
});

test('no live provider call is reachable from a push event', () => {
  assert.match(workflow, /gemini-shard:\s*\n\s*needs: plan/);
  assert.match(workflow, /github\.event_name == 'workflow_dispatch' && inputs\.approve_live_inference == true/);
});
