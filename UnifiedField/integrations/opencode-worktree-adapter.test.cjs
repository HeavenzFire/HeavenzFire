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

test('task contract rejects missing and option-like inputs', () => {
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

test('runner creates a detached worktree, captures untracked proposals, and uses fixed non-shell arguments', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-opencode-test-'));
  const repo = path.join(root, 'repo');
  const parent = path.join(root, 'worktrees');
  fs.mkdirSync(repo);
  const calls = [];
  const commit = 'a'.repeat(40);
  const fakeRunFile = async (command, args, opts) => {
    calls.push({ command, args, cwd: opts.cwd });
    if (command === 'git' && args[0] === 'rev-parse' && args[1] === '--show-toplevel') {
      return { stdout: (opts.cwd === repo ? repo : opts.cwd) + '\n', stderr: '' };
    }
    if (command === 'git' && args[0] === 'rev-parse' && args[1] === '--verify') {
      return { stdout: commit + '\n', stderr: '' };
    }
    if (command === 'git' && args[0] === 'worktree' && args[1] === 'add') {
      fs.mkdirSync(args[3], { recursive: true });
      fs.writeFileSync(path.join(args[3], '.git'), 'gitdir: fake\n');
      return { stdout: 'prepared worktree\n', stderr: '' };
    }
    if (command === 'git' && args[0] === 'status') return { stdout: args[1] === '--porcelain' ? '' : '?? new-file.txt\n', stderr: '' };
    if (command === 'opencode' && args[0] === '--version') return { stdout: '2.0.0\\n', stderr: '' };
    if (command === 'opencode') {
      const agentPath = path.join(opts.cwd, '.opencode', 'agents', args[args.indexOf('--agent') + 1] + '.md');
      assert.equal(fs.existsSync(agentPath), true);
      fs.writeFileSync(path.join(opts.cwd, 'new-file.txt'), 'proposal content');
      return { stdout: '{"type":"text","text":"change proposal"}\n', stderr: '' };
    }
    if (command === 'git' && args[0] === 'diff') return { stdout: '', stderr: '' };
    if (command === 'git' && args[0] === 'ls-files') return { stdout: 'new-file.txt\0', stderr: '' };
    throw new Error('unexpected_command: ' + command + ' ' + args.join(' '));
  };

  try {
    const adapter = createOpenCodeWorktreeAdapter({
      repoRoot: repo,
      worktreeParent: parent,
      runFile: fakeRunFile,
      env: { TEST_FLAG: '1' }
    });
    const result = await adapter.run({ taskId: 'task-123', intent: 'Add a bounded adapter test', baseRef: 'main' });
    assert.equal(result.ok, true);
    assert.equal(result.verification, 'NOT_RUN');
    assert.equal(result.release_state, 'HOLD');
    assert.equal(result.merge_performed, false);
    assert.equal(result.push_performed, false);
    assert.match(result.output.stdout, /change proposal/);
    assert.deepEqual(result.untracked_files, [{ path: 'new-file.txt', content: 'proposal content' }]);
    assert.ok(calls.some(call => call.command === 'opencode' && call.args[0] === 'run' &&
      call.args.includes('--standalone') && call.args.includes('--format') && call.args.includes('json')));
    assert.ok(calls.every(call => !call.args.some(arg => typeof arg === 'string' && arg.includes('&&'))));
    assert.equal(fs.existsSync(path.join(result.worktree_path, '.opencode')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('runner refuses OpenCode v1 before creating a worktree', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-opencode-v1-'));
  const repo = path.join(root, 'repo');
  const parent = path.join(root, 'worktrees');
  fs.mkdirSync(repo);
  const adapter = createOpenCodeWorktreeAdapter({
    repoRoot: repo,
    worktreeParent: parent,
    runFile: async (command, args) => {
      if (command === 'opencode' && args[0] === '--version') return { stdout: '1.9.9\n', stderr: '' };
      throw new Error('version_check_should_fail_before_git');
    }
  });
  try {
    await assert.rejects(
      () => adapter.run({ taskId: 'task-v1', intent: 'Review safely', baseRef: 'main' }),
      /OpenCode_v2_or_newer_required/
    );
    assert.equal(fs.existsSync(parent) && fs.readdirSync(parent).length > 0, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
