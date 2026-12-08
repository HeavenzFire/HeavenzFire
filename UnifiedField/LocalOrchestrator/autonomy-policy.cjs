'use strict';

// Autonomous orchestration is limited to local model analysis.
// Model outputs are data only: this capability grants no filesystem, shell,
// browser, repository mutation, deployment, messaging, or external API tools.
const POLICY_VERSION = 'hf-orchestrator-autonomy.v1';

function authorizeAutonomousAnalysis(input, maxGoalChars = 12000) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { decision: 'DENY', policy: POLICY_VERSION, reason: 'task_input_must_be_an_object' };
  }
  if (input.executionMode !== 'analysis-only') {
    return { decision: 'DENY', policy: POLICY_VERSION, reason: 'execution_mode_must_be_analysis_only' };
  }
  if (typeof input.goal !== 'string' || !input.goal.trim() || input.goal.length > maxGoalChars) {
    return { decision: 'DENY', policy: POLICY_VERSION, reason: 'goal_missing_or_exceeds_limit' };
  }
  for (const key of ['tools', 'commands', 'writeTargets', 'externalActions']) {
    if (input[key] !== undefined) {
      return { decision: 'DENY', policy: POLICY_VERSION, reason: 'side_effect_capability_requested:' + key };
    }
  }
  return {
    decision: 'ALLOW',
    policy: POLICY_VERSION,
    capability: 'local.agent.analysis.16role',
    constraints: {
      roleCount: 16,
      outputOnly: true,
      localInferenceOnly: true,
      filesystem: false,
      shell: false,
      browser: false,
      repositoryWrites: false,
      deployment: false,
      externalCommunications: false
    },
    reason: 'Task is bounded to local 16-role analysis; model output is never executed.'
  };
}

module.exports = { POLICY_VERSION, authorizeAutonomousAnalysis };
