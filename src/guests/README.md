# Agent 62 — Guest Presence

`guest-presence.cjs` is a dependency-free, in-memory room control plane for invited guest avatars. It is designed to be composed into the Avatar Body / room transport layer; it does not itself transmit audio/video, render avatars, record media, or open network listeners.

## Security model

- Invitations are 256-bit random bearer tokens. Only SHA-256 token digests are retained; tokens are single-use, expire (15 minutes by default), and are never returned in room snapshots or audit events.
- Admission requires an explicit `accepted: true` action and a bounded display name. Avatar assignment is an opaque local `avatarId`, not an arbitrary URL.
- Permission tiers are `owner`, `moderator`, `presenter`, `guest`, and `observer`. Moderators may invite guests/observers, mute guests, and remove guests/observers. Only the owner may assign roles or close the room. Moderators may stop an active recording as a safety action but cannot start one. No moderator can remove the owner, another moderator, or a presenter.
- Audio, video, and recording consent are separate, explicit booleans and default to `false`. Audio/video publishing capabilities remain unavailable until the matching consent is granted; muting also disables audio publishing. Recording cannot enter the active state until every active participant—including the host—has opted in. Revoking consent, leaving, removal, or a new participant joining immediately clears the recording state.
- `recording.indicator` is `RECORDING` only while the control plane has unanimous current consent and an explicit owner start action. This state is an indicator/gate only; it does not prove a recorder is connected or that media is being captured.
- A bounded 500-event audit trail records invite, join, consent, moderation, role, recording, leave, and close transitions. Read access requires a current participant ID.
- The room is capped at 64 participants and 256 outstanding invite records. No third-party dependencies, telemetry, cloud calls, or persistent guest data are added.

## API

```js
const { createGuestPresence } = require('./guest-presence.cjs');
const room = createGuestPresence({ roomId: 'project-room', ownerId: 'host', ownerName: 'Host' });
const invite = room.createInvite('host', { role: 'guest' }); // deliver invite.token out-of-band
const guest = room.join(invite.token, {
  accepted: true,
  participantId: 'guest-01',
  displayName: 'Guest One',
  avatarId: 'approved-avatar-01'
});
room.setConsent(guest.participantId, { audio: true, video: false, recording: false });
const state = room.snapshot();
```

The transport/UI must display the returned recording indicator to every participant and must not start an actual recorder unless `recording.active === true`. The transport must authenticate participant IDs and render display names as escaped text; this module is a policy engine, not an authentication server. Persisting sessions, distributing invite links, WebRTC/media transport, avatar rendering, cross-process moderation, and a real recorder adapter are intentionally not claimed as implemented.

## Tests

Run from the repository root:

```sh
node --test src/guests/guest-presence.test.cjs
```
