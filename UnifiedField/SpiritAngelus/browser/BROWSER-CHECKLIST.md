# Spirit Angelus own-browser checklist

Scope: only the user's own browser profile and current site origin. No platform bypass, no cross-user inspection, no interference with any other system.

## Before enabling filters
- [ ] Confirm this is the intended browser profile and site tab.
- [ ] Inspect DevTools Network using names only: host, path, status. Do not copy headers, bodies, cookies, tokens, or query values.
- [ ] Hostname for both observed paths is TBD. The default filter uses a path-only match and can match any host. Verify the host and replace with an exact-host rule before relying on it.
- [ ] Import filters/spirit-angelus-default.txt into the user's own uBlock Origin or AdGuard-compatible custom filters.
- [ ] Verify the registration request by request name/path/status only.
- [ ] Keep filters/spirit-angelus-voice-risk-opt-in.txt separate. It is not enabled by default.

## Voice-risk opt-in
- [ ] Read the warning: blocking realtime/wm may break voice, live audio, or realtime sessions.
- [ ] Only if accepted, add the separate optional filter.
- [ ] Rollback: disable/remove only the realtime/wm rule and reload the user's own page.

## Cleanup
- [ ] Read the script warning. Storage/cookie deletion is not reliably reversible; sites may recreate names; cookies may affect login/session state.
- [ ] Open the intended site tab and DevTools Console in the user's own browser profile.
- [ ] Run cleanup/cleanup-own-browser.js as a DevTools Snippet or paste its source into the console.
- [ ] Confirm the prompt only after reviewing the names-only before list.
- [ ] Compare before/after names-only output. Do not claim deletion if a name remains or an inaccessible area was not inspected.
- [ ] HttpOnly cookies or cookies not visible to the current origin require the browser's own site-data UI; search/delete by exact name only. Never clear all site data.

## Verification record
For each rule, record only host (if verified), path, status, and whether the request was observed blocked. For each key/cookie, record storage area, exact name, and before/after presence. Never record values. Distinguish CLAIMED from MEASURED; if DevTools or storage inspection was not performed, mark UNKNOWN.
