'use strict';

const { createVerifiedMetaRouter } = require('./meta-router.cjs');
const { createMicroSandboxAdapterHost } = require('./microsandbox-adapter-host.cjs');

async function createMicroSandboxMetaRouter({
  manifests,
  adapterRoot,
  approvalPublicKey,
  sandboxPublicKey,
  sandboxSigningPrivateKey,
  image,
  sandbox,
  now = () => Date.now()
} = {}) {
  if (!sandboxSigningPrivateKey) throw new TypeError('sandbox_attestation_signing_key_required');
  const sandboxHost = createMicroSandboxAdapterHost({
    image,
    signingPrivateKey: sandboxSigningPrivateKey,
    sandbox,
    now
  });
  return createVerifiedMetaRouter({
    manifests,
    adapterRoot,
    approvalPublicKey,
    sandboxPublicKey,
    sandboxHost,
    now
  });
}

module.exports = { createMicroSandboxMetaRouter };
