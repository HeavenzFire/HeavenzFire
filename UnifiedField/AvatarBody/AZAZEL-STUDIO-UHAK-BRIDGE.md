# Azazel Studio — Universal Avatar Kernel bridge

This adapter exposes the canonical UHAK-01 articulated rig and validated pose state to Azazel Studio while reading the existing AvatarBody runtime through an injected read-only callback.

## Contract

- Imports the shared UHAK-01 rig contract from `../AvatarKernel/avatar-rig.cjs`.
- Provides a complete neutral pose, validated pose updates, deterministic reset, and a versioned Studio snapshot.
- May read AvatarBody state through `getBodyState()`; it does not call movement, hardware, perception, or sensory mutation APIs.
- Physical actuation remains disabled.
- Renderer and skinned mesh capabilities are explicitly reported as unavailable. This bridge does not claim to render a human.

## Use

```js
const { createAzazelStudioAvatarAdapter } = require('./azazel-studio-avatar-adapter.cjs');
const { createAvatarBody } = require('./avatar-body.cjs');

const body = createAvatarBody();
const studioAvatar = createAzazelStudioAvatarAdapter({
  getBodyState: () => body.getState()
});

const snapshot = studioAvatar.getSnapshot();
```

## Tests

From repository root:

```powershell
node --test .\UnifiedField\AvatarKernel\avatar-rig.test.cjs .\UnifiedField\AvatarBody\azazel-studio-avatar-adapter.test.cjs
```

These tests cover the rig contract and Studio bridge. They do not prove renderer, mesh skinning, anatomy accuracy, or animation quality.
