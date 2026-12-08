'use strict';

function deriveNextMeshTransition(task, meshTask, dispatch) {
  if (!task || !meshTask || !dispatch || dispatch.status !== 'dispatched') return null;
  if (dispatch.taskId !== task.taskId || dispatch.meshTaskId !== meshTask.task_id) return null;

  if (task.status === 'proposed' && task.approvalState === 'pending') {
    return {
      nextStatus: 'approved',
      approvalState: 'approved',
      actor: 'unified-field-dashboard-recovery',
      evidenceItem: {
        kind: 'approval_recovery',
        summary: 'Recovered explicit approval from the durable dashboard dispatch ledger; mesh task ' + meshTask.task_id + ' is linked to this proposal.'
      }
    };
  }
  if (task.status === 'approved' && task.approvalState === 'approved') {
    return {
      nextStatus: 'running',
      approvalState: 'approved',
      actor: 'unified-field-dashboard-reconciliation',
      evidenceItem: {
        kind: 'mesh_dispatch',
        summary: 'Linked to mesh task ' + meshTask.task_id + ' with current mesh state ' + meshTask.status + '.'
      }
    };
  }
  if (task.status !== 'running') return null;

  if (meshTask.status === 'failed') {
    return {
      nextStatus: 'failed',
      approvalState: 'approved',
      actor: 'unified-field-dashboard-reconciliation',
      evidenceItem: {
        kind: 'mesh_failure',
        summary: 'Mesh task ' + meshTask.task_id + ' failed: ' + String(meshTask.error || 'unspecified mesh failure').slice(0, 1500)
      }
    };
  }
  if (meshTask.status === 'completed' && meshTask.type === 'model_task') {
    return {
      nextStatus: 'review_required',
      approvalState: 'approved',
      actor: 'unified-field-dashboard-reconciliation',
      evidenceItem: {
        kind: 'model_output_review',
        summary: 'Mesh task ' + meshTask.task_id + ' returned model output. Semantic validation has not been established; retain the result as untrusted evidence and require LOKI/human review before acceptance.'
      }
    };
  }
  if (meshTask.status === 'completed' && meshTask.type === 'hash_task') {
    const result = meshTask.result || {};
    return {
      nextStatus: 'completed',
      approvalState: 'approved',
      actor: 'unified-field-dashboard-reconciliation',
      evidenceItem: {
        kind: 'deterministic_hash_result',
        summary: 'Mesh task ' + meshTask.task_id + ' completed deterministic ' + String(result.algorithm || 'hash') + ' work; rounds=' + String(result.rounds ?? 'unknown') + '; digest=' + String(result.digest || 'not supplied') + '.'
      }
    };
  }
  return null;
}

module.exports = { deriveNextMeshTransition };
