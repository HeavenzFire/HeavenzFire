'use strict';

// Static discovery catalog from the two inspected MCP surfaces.
// Every entry is deliberately disabled until a separately verified adapter
// digest, explicit approval, and sandboxed runtime are registered.
const disabled = (toolId, name, description, adapterId, inputSchema, risk, scope) => ({
  toolId, name, version: '0.1.0', description, adapterId,
  adapterDigest: null, inputSchema, risk, scope,
  enabled: false, approved: false, approvalExpiresAt: 0,
  costPolicy: 'free_or_owned', egress: { mode: 'deny' }
});
const object = (properties = {}, required = []) => ({
  type: 'object', properties, required, additionalProperties: false
});
const str = { type: 'string' };
const num = { type: 'number' };

const TOOL_CATALOG = Object.freeze([
  disabled('workstation.heavenzfire_status', 'heavenzfire_status', 'Check local HeavenzFire bridge and MCP service health.', 'workstation-mcp', object(), 'read', ['local-service-health']),
  disabled('workstation.list_files', 'list_files', 'List files and folders inside the authorized workstation root.', 'workstation-mcp', object({ path: str }), 'read', ['authorized-workstation-root']),
  disabled('workstation.read_file', 'read_file', 'Read a UTF-8 file inside the authorized workstation root.', 'workstation-mcp', object({ path: str }, ['path']), 'read', ['authorized-workstation-root']),
  disabled('workstation.write_file', 'write_file', 'Write UTF-8 text inside the authorized workstation root.', 'workstation-mcp', object({ path: str, content: str }, ['path', 'content']), 'write', ['authorized-workstation-root']),
  disabled('workstation.run_command', 'run_command', 'Run PowerShell only when separately enabled by the local launcher.', 'workstation-mcp', object({ command: str, cwd: str }, ['command']), 'destructive', ['local-process-execution']),
  disabled('browser.browser_create_session', 'browser_create_session', 'Create an isolated browser session with an exact-origin allowlist.', 'browser-platform', object({ allowedOrigins: { type: 'array', minItems: 1, maxItems: 20, items: str }, startUrl: str }, ['allowedOrigins']), 'write', ['isolated-browser-session']),
  disabled('browser.browser_list_sessions', 'browser_list_sessions', 'List active browser sessions.', 'browser-platform', object(), 'read', ['isolated-browser-session']),
  disabled('browser.browser_close_session', 'browser_close_session', 'Close a browser session and discard its isolated context.', 'browser-platform', object({ sessionId: str }, ['sessionId']), 'write', ['isolated-browser-session']),
  disabled('browser.browser_navigate', 'browser_navigate', 'Navigate a session to an allowlisted URL.', 'browser-platform', object({ sessionId: str, url: str }, ['sessionId', 'url']), 'write', ['allowlisted-browser-origin']),
  disabled('browser.browser_click', 'browser_click', 'Click the first element matching a Playwright selector.', 'browser-platform', object({ sessionId: str, selector: str }, ['sessionId', 'selector']), 'write', ['isolated-browser-session']),
  disabled('browser.browser_fill', 'browser_fill', 'Fill an input matching a Playwright selector.', 'browser-platform', object({ sessionId: str, selector: str, value: str }, ['sessionId', 'selector', 'value']), 'write', ['isolated-browser-session']),
  disabled('browser.browser_press', 'browser_press', 'Press a keyboard key on an element matching a Playwright selector.', 'browser-platform', object({ sessionId: str, selector: str, key: str }, ['sessionId', 'selector', 'key']), 'write', ['isolated-browser-session']),
  disabled('browser.browser_scroll', 'browser_scroll', 'Scroll the current browser page.', 'browser-platform', object({ sessionId: str, deltaX: num, deltaY: num }, ['sessionId']), 'write', ['isolated-browser-session']),
  disabled('browser.browser_back', 'browser_back', 'Navigate backward in browser history.', 'browser-platform', object({ sessionId: str }, ['sessionId']), 'write', ['isolated-browser-session']),
  disabled('browser.browser_forward', 'browser_forward', 'Navigate forward in browser history.', 'browser-platform', object({ sessionId: str }, ['sessionId']), 'write', ['isolated-browser-session']),
  disabled('browser.browser_reload', 'browser_reload', 'Reload the current browser page.', 'browser-platform', object({ sessionId: str }, ['sessionId']), 'write', ['isolated-browser-session']),
  disabled('browser.browser_snapshot', 'browser_snapshot', 'Return the current URL, title, and visible page text.', 'browser-platform', object({ sessionId: str }, ['sessionId']), 'read', ['isolated-browser-session']),
  disabled('browser.browser_screenshot', 'browser_screenshot', 'Capture the current browser viewport as a JPEG image.', 'browser-platform', object({ sessionId: str }, ['sessionId']), 'read', ['isolated-browser-session'])
]);

module.exports = { TOOL_CATALOG };
