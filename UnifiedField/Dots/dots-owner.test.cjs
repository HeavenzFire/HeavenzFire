'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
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
