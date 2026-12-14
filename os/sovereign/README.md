# HeavenzFire Sovereign OS Layer (W6-5)

Status: reference implementation / integration baseline. This is **not** a released OS image, a kernel fork, or a production security certification.

## Goals

A local-first Linux host with an immutable operating-system image, transactional updates, rollback, rootless application workloads, and an offline-capable control plane. The OS layer is intentionally separate from application services and from the quantum/classical inference stack.

## Architecture

| Boundary | Contract |
|---|---|
| Boot | UEFI Secure Boot where hardware supports it; firmware and boot-chain state are measured and documented |
| Image | bootc-compatible OCI image; release builds pin the base image by digest |
| Root | Image-managed host; no routine mutable package installation on deployed systems |
| Updates | Signed image provenance; stage update, validate, reboot into new deployment, retain previous deployment for rollback |
| Workloads | Rootless Podman/Quadlet by default; no host PID/network/IPC namespace sharing unless explicitly justified |
| Confinement | SELinux enforcing, seccomp, dropped Linux capabilities, read-only mounts, resource limits |
| Secrets | TPM2-backed key sealing where available; otherwise encrypted local secret store with recovery procedure |
| Data | Separate persistent data mount; system rollback must not silently roll back user data |
| Networking | Default-drop inbound firewall baseline; loopback control plane; outbound allow-list enforcement remains a release blocker |
| Management | Local control plane at 127.0.0.1:8765; no cloud account required for boot, login, update verification, or recovery |
| Telemetry | Disabled by default; no third-party analytics, advertising, tracking, or outbound reporting |

## Repository layout

- `Containerfile`: bootc image starting point.
- `config/host-boundary.json`: machine-readable host policy contract.
- `systemd/`: minimal host baseline hardening.
- `scripts/preflight.sh`: local static preflight checks.
- `scripts/verify-image-reference.py`: rejects floating image tags for release builds.
- `tests/`: dependency-free policy regression tests.

## Build and test

Build only after selecting a reviewed, supported Fedora bootc base image and pinning it by immutable digest:

```sh
export FEDORA_BOOTC_IMAGE='quay.io/fedora/fedora-bootc:<reviewed-tag>@sha256:<verified-digest>'
podman build --build-arg FEDORA_BOOTC_IMAGE="$FEDORA_BOOTC_IMAGE" -t localhost/heavenzfire-os:dev -f Containerfile .
python3 scripts/verify-image-reference.py "$FEDORA_BOOTC_IMAGE"
python3 -m unittest discover -s tests -v
sh scripts/preflight.sh
```

The placeholder digest above is deliberately not a usable release value. Obtain the digest from the upstream registry, verify its signature/provenance, record the source and retrieval date, and commit the reviewed value in the release lock file before producing a release.

For a local bootc host, inspect first; do not deploy blindly:

```sh
bootc status
bootc upgrade --check
```

After a staged update, follow the documented maintenance window and recovery procedure. Verify health after reboot. If the new deployment fails, use the bootloader's previous deployment entry or the supported `bootc rollback` workflow, then inspect logs before retrying.

## Update and rollback protocol

1. CI builds from a digest-pinned base and produces an SBOM, image digest, provenance attestation, and vulnerability report.
2. Release signing keys remain outside CI build workers. Sign the final image digest with the project release key.
3. Client verifies signature, signer identity, policy, and provenance before staging.
4. Stage the image as a new deployment; preserve the current known-good deployment.
5. Reboot only with explicit local policy approval (or an explicitly configured maintenance window).
6. Health checks validate boot completion, storage availability, local control plane, security enforcement, and required offline services.
7. A failed health check triggers a human-visible rollback recommendation or a pre-authorized bounded rollback policy. Never delete the last known-good deployment.
8. Keep user data on separately managed persistent volumes; take verified backups before schema-changing migrations.

## Sandbox contract

Rootless containers are the default. Every workload must declare:
- non-root UID/GID;
- read-only root filesystem unless write paths are enumerated;
- explicit bind mounts (no broad host filesystem mount);
- dropped capabilities (add only individually justified capabilities);
- seccomp profile and SELinux label;
- CPU, memory, process, and I/O limits;
- network policy (none, loopback, or named allow-list);
- secret references, never literal credentials in image layers;
- lifecycle, health check, and rollback behavior.

Do not treat containers as a hostile-code boundary equivalent to a VM. Untrusted or mutually hostile workloads require a dedicated VM/microVM boundary and a separately reviewed device-access policy.

## Quantum-classical hybrid compatibility

The OS supplies hardware discovery and isolation boundaries; it does not claim quantum hardware support by itself. Quantum adapters, simulators, classical CPU/GPU/NPU runtimes, and orchestration remain userspace services. Device access is opt-in through narrow device nodes and group/ACL policy. Offline queues must persist locally and must not leak payloads to remote services. Cryptographic policy is delegated to the W6-3/W6-4 layers; this OS must accept hybrid TLS and PQ signature verification once their interfaces and supported libraries are integrated.

## Acceptance criteria

- [ ] Base image digest pinned and provenance verified for every release.
- [ ] Secure Boot chain documented and verified on each supported hardware profile.
- [ ] SELinux enforcing; no blanket permissive exceptions.
- [ ] Host root filesystem is image-managed; mutable state is explicit.
- [ ] Update verification rejects unsigned or wrong-signer images.
- [ ] Failed update preserves a bootable previous deployment.
- [ ] Rootless workload defaults and deny-by-default network policy tested.
- [ ] Offline boot, login, local inference, local control plane, and recovery tested with network physically disconnected.
- [ ] No telemetry or unsolicited outbound connections demonstrated by packet capture.
- [ ] Backup/restore tested independently of OS rollback.
- [ ] Hardware matrix covers TPM, Secure Boot, GPU/NPU, storage, and network devices.
- [ ] Independent security review and threat-model sign-off completed.

## Honest limitations

This branch provides a reference image recipe, policy contract, host baseline, and static tests. It does not yet provide a signed bootable ISO, a tested installer, a signed update repository, an implemented control-plane daemon, hardware qualification, runtime sandbox integration tests, or an independent security audit. Those are release blockers, not implied achievements.
