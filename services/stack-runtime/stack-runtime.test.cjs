'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..','..');
const runtime=path.join(root,'services','stack-runtime');
const launcher=fs.readFileSync(path.join(runtime,'start_stack.ps1'),'utf8');
const installer=fs.readFileSync(path.join(runtime,'install-stack-task.ps1'),'utf8');
test('unified launcher enforces a non-lowerable 1536 MiB admission floor',()=>{assert.match(launcher,/MinimumFreeRamMiB = 1536/);assert.match(launcher,/minimum_ram_policy_cannot_be_lowered_below_1536_mib/);assert.match(launcher,/FREE_RAM_BELOW_REQUIRED_THRESHOLD/);});
test('launcher composes owned MCP and CANOPY launchers without shell or tunnel',()=>{assert.match(launcher,/Start-HeavenzFire-MCP\.ps1/);assert.match(launcher,/start-canopy-stack\.ps1/);assert.doesNotMatch(launcher,/-EnableShell|-ExposeTunnel|-FullProfile/);});
test('launcher verifies local identities and ports including Avatar Body',()=>{for(const [port,service] of [['18888','heavenzfire-mcp'],['18990','heavenzfire-peerlink-hub'],['18797','heavenzfire-local-16-agent-orchestrator'],['8799','heavenzfire-avatar-body']]){assert.ok(launcher.includes(port));assert.ok(launcher.includes(service));}});
test('launcher never kills arbitrary processes and labels reboot evidence honestly',()=>{assert.doesNotMatch(launcher,/Stop-Process|taskkill|Stop-Service/i);assert.match(launcher,/rebootSurvival='NOT_PROVEN_BY_LAUNCH/);});
test('scheduled task is limited, periodic and refuses silent replacement',()=>{assert.match(installer,/HeavenzFire-StackRuntime/);assert.match(installer,/stack_runtime_task_exists_inspect_before_replacing/);assert.match(installer,/RunLevel Limited/);assert.match(installer,/AtLogOn/);assert.match(installer,/RepetitionInterval \(New-TimeSpan -Minutes 5\)/);assert.match(installer,/RestartCount 3/);});

\n