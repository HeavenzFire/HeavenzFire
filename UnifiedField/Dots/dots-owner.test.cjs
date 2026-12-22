'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { resolveKeyDirectory } = require('./dots-owner.cjs');

test('owner key generation defaults to a user-private directory outside the repository', () => {
  const directory = resolveKeyDirectory();
  const repositoryRoot = path.resolve(__dirname, '../..');
  const relative = path.relative(repositoryRoot, directory);
  assert.equal(directory, path.resolve(os.homedir(), '.heavenzfire', 'dots-keys'));
  assert.ok(relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative));
});

test('owner key generation rejects paths inside the repository', () => {
  const repositoryRoot = path.resolve(__dirname, '../..');
  assert.throws(() => resolveKeyDirectory(path.join(repositoryRoot, 'UnifiedField', 'Dots', 'owner-keys')),
    { message: 'owner_keys_must_be_outside_repository' });
  assert.throws(() => resolveKeyDirectory(repositoryRoot),
    { message: 'owner_keys_must_be_outside_repository' });
});

test('owner key generation accepts an explicit external directory', () => {
  const external = path.resolve(os.tmpdir(), 'heavenzfire-owner-keys-test');
  assert.equal(resolveKeyDirectory(external), external);
});

test('owner key generation rejects an external symlink that resolves into the repository', t => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'heavenzfire-owner-link-'));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const link = path.join(parent, 'repository-link');
  const repositoryRoot = path.resolve(__dirname, '../..');
  fs.symlinkSync(repositoryRoot, link, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => resolveKeyDirectory(path.join(link, 'owner-keys')),
    { message: 'owner_keys_must_be_outside_repository' });
});
