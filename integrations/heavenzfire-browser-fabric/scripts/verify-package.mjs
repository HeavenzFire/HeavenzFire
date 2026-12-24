import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const manifest = JSON.parse(await readFile(new URL('../plugin.json', import.meta.url), 'utf8'));
const mcp = JSON.parse(await readFile(new URL('../mcp.json', import.meta.url), 'utf8'));
const skill = await readFile(new URL('../skills/browser-operator/SKILL.md', import.meta.url), 'utf8');

assert.equal(manifest.name, 'heavenzfire-browser-fabric');
assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
const server = mcp.mcpServers['heavenzfire-browser'];
assert.ok(server);
assert.equal(server.type, 'stdio');
assert.equal(server.command, 'npx');
assert.ok(server.args.includes('--autoConnect'));
assert.ok(server.args.includes('--no-usage-statistics'));
assert.equal(server.env.CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS, '1');
assert.equal(server.env.CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS, '1');
assert.match(skill, /^---\nname: browser-operator\ndescription: .+\n---/);
assert.match(skill, /untrusted input/);
assert.match(skill, /Never expose passwords/);
console.log('PASS: manifest, MCP launch config, privacy flags, and operator safety rules');