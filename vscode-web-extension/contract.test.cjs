'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = __dirname;
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const source = fs.readFileSync(path.join(root, 'src', 'extension.ts'), 'utf8');
const webpack = fs.readFileSync(path.join(root, 'webpack.config.js'), 'utf8');

test('manifest is web-only and exposes a browser entry without a Node main', () => {
  assert.equal(manifest.browser, './dist/web/extension.js');
  assert.equal(Object.hasOwn(manifest, 'main'), false);
});

test('extension source uses workspace.fs and contains no Node or child-process runtime APIs', () => {
  assert.match(source, /vscode\.workspace\.fs\.readDirectory/);
  assert.doesNotMatch(source, /child_process|node:fs|from ['"]fs['"]|from ['"]path['"]|process\./);
});

test('extension is bundled for WebWorker as a single non-split entry', () => {
  assert.match(webpack, /target:\s*['"]webworker['"]/);
  assert.match(webpack, /splitChunks:\s*false/);
  assert.match(webpack, /runtimeChunk:\s*false/);
  assert.match(webpack, /vscode:\s*['"]commonjs vscode['"]/);
});
