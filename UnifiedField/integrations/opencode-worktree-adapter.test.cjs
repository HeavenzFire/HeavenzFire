'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  AGENT_TEMPLATE,
  validateTask,
  createOpenCodeWorktreeAdapter
} = require('./opencode-worktree-adapter.cjs');

test('task contract rejects missing, oversized, and option-like inputs', () => {
  assert.throws(() => validateTask({}), /invalid_task_id/);
  assert.throws(() => validateTask({ taskId: 'x', intent: ' ', baseRef: 'main' }), /invalid_task_intent/);
  assert.throws(() => validateTask({ taskId: 'x', intent: 'do work', baseRef: '--upload-pack=bad' }), /invalid_base_ref/);
  assert.throws(() => validateTask({ taskId: 'x', intent: 'do work', baseRef: 'main; rm -rf /' }), /invalid_base_ref/);
});

test('agent policy denies all tools by default, then permits only scoped read and edit tools', () => {
  assert.match(AGENT_TEMPLATE, /action: "\*"[\s\S]*effect: deny/);
  for (const action of ['read', 'glob', 'grep', 'edit']) assert.match(AGENT_TEMPLATE, new RegExp('action: ' + action));
  assert.match(AGENT_TEMPLATE, /Do not use shell/);
  assert.match(AGENT_TEMPLATE, /Do not merge, commit, push, deploy/);
});

test('runner creates a detached worktree and invokes OpenCode with fixed non-shell arguments', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-opencode-test-'));
  const repo = path.join(root, 'repo');
  const parent = path.join(root, 'worktrees');
  fs.mkdirSync(repo);
  const calls = [];
  const commit = 'a'.repeat(40);
  const fakeExecFile = (command, args, opts, callback) => {
    calls.push({ command, args, cwd: opts.cwd });
    if (command === 'git' && args[0] === 'rev-parse' && args[1] === '--show-toplevel') {
      callback(null, { stdout: opts.cwd === repo ? repo + '\n' : opts.cwd + '\n', stderr: '' });
      return;
    }
    if (command === 'git' && args[0] === 'rev-parse' && args[1] === '--verify') {
      callback(null, { stdout: commit + '\n', stderr: '' });
      return;
    }
    if (command === 'git' && args[0] === 'worktree' && args[1] === 'add') {
      fs.mkdirSync(args[3], { recursive: true });
      fs.writeFileSync(path.join(args[3], '.git'), 'gitdir: fake\n');
      callback(null, { stdout: 'prepared worktree\n', stderr: '' });
      return;
    }
    if (command === 'git' && args[0] === 'status') {
      callback(null, { stdout: '', stderr: '' });
      return;
    }
    if (command === 'opencode') {
      const agentPath = path.join(opts.cwd, '.opencode', 'agents', args[args.indexOf('--agent') + 1] + '.md');
      assert.equal(fs.existsSync(agentPath), true);
      callback(null, { stdout: '{"type":"text","text":"change proposal"}\n', stderr: '' });
      return;
    }
    if (command === 'git' && args[0] === 'diff') {
      callback(null, { stdout: '', stderr: '' });
      return;
    }
    callback(new Error('unexpected_command: ' + command + ' ' + args.join(' ')));
  };

  try {
    const adapter = createOpenCodeWorktreeAdapter({
      repoRoot: repo,
      worktreeParent: parent,
      execFile: fakeExecFile,
      env: { TEST_FLAG: '1' }
    });
    const result = await adapter.run({ taskId: 'task-123', intent: 'Add a bounded adapter test', baseRef: 'main' });
    assert.equal(result.ok, true);
    assert.equal(result.verification, 'NOT_RUN');
    assert.equal(result.release_state, 'HOLD');
    assert.equal(result.merge_performed, false);
    assert.equal(result.push_performed, false);
    assert.match(result.output.stdout, /change proposal/);
    assert.ok(calls.some(call => call.command === 'opencode' && call.args[0] === 'run' &&
      call.args.includes('--standalone') && call.args.includes('--format') && call.args.includes('json')));
    assert.ok(calls.every(call => !call.args.some(arg => typeof arg === 'string' && arg.includes('&&'))));
    assert.equal(fs.existsSync(path.join(result.worktree_path, '.opencode')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
