"""Dependency-free W3-7 reference model; not production cryptography/networking."""
from dataclasses import dataclass
from enum import Enum
from typing import Iterable


class Gate(str, Enum):
    OPEN = "OPEN"
    PROTECTED = "PROTECTED"
    PROHIBITED = "PROHIBITED"


class Status(str, Enum):
    PROPOSED = "PROPOSED"
    COMMITTED = "COMMITTED"
    CHALLENGED = "CHALLENGED"
    VETOED = "VETOED"
    ABORTED = "ABORTED"
    HOLD = "HOLD"


@dataclass(frozen=True)
class Member:
    validator_id: str
    root_identity: str


@dataclass(frozen=True)
class Vote:
    validator_id: str
    root_identity: str
    phase: str
    digest: str
    epoch: int
    height: int
    round: int
    signature_valid: bool = True


@dataclass(frozen=True)
class Certificate:
    phase: str
    digest: str
    epoch: int
    height: int
    round: int
    signers: tuple[str, ...]


def quorum_size(n: int) -> int:
    if n < 4 or (n - 1) % 3:
        raise ValueError("committee must satisfy N=3f+1 and N>=4")
    return 2 * ((n - 1) // 3) + 1


def form_certificate(votes: Iterable[Vote], members: Iterable[Member],
                     phase: str, digest: str, epoch: int,
                     height: int, round_: int) -> Certificate | None:
    members = tuple(members)
    try:
        threshold = quorum_size(len(members))
    except ValueError:
        return None
    by_id = {m.validator_id: m for m in members}
    accepted = {}
    for v in votes:
        m = by_id.get(v.validator_id)
        if (m is None or not v.signature_valid or m.root_identity != v.root_identity
            or v.phase != phase or v.digest != digest or v.epoch != epoch
            or v.height != height or v.round != round_):
            continue
        accepted[v.validator_id] = v.root_identity
    one_per_root = {}
    for vid, root in accepted.items():
        one_per_root.setdefault(root, vid)
    if len(one_per_root) < threshold:
        return None
    return Certificate(phase, digest, epoch, height, round_,
                       tuple(sorted(one_per_root.values())))


def verify_certificate(cert: Certificate, members: Iterable[Member],
                       phase: str, digest: str, epoch: int,
                       height: int, round_: int) -> bool:
    members = tuple(members)
    try:
        threshold = quorum_size(len(members))
    except ValueError:
        return False
    by_id = {m.validator_id: m for m in members}
    if (cert.phase, cert.digest, cert.epoch, cert.height, cert.round) != (
        phase, digest, epoch, height, round_):
        return False
    if len(set(cert.signers)) != len(cert.signers):
        return False
    roots = set()
    for vid in cert.signers:
        if vid not in by_id:
            return False
        roots.add(by_id[vid].root_identity)
    return len(roots) >= threshold


@dataclass
class Decision:
    digest: str
    gate: Gate
    status: Status = Status.PROPOSED
    approved_digest: str | None = None
    vetoed_digest: str | None = None
    prepare_qc: Certificate | None = None
    commit_qc: Certificate | None = None

    def challenge(self):
        if self.status not in (Status.COMMITTED, Status.VETOED):
            self.status = Status.CHALLENGED

    def approve(self, digest: str):
        if digest == self.digest and self.vetoed_digest != self.digest:
            self.approved_digest = digest

    def veto(self, digest: str):
        if digest == self.digest:
            self.vetoed_digest = digest
            self.status = Status.VETOED

    def commit(self, prepare: Certificate, commit: Certificate,
               members: Iterable[Member], epoch: int,
               height: int, round_: int) -> bool:
        if self.status in (Status.VETOED, Status.CHALLENGED, Status.ABORTED):
            return False
        if not verify_certificate(prepare, members, "PREPARE", self.digest,
                                  epoch, height, round_):
            return False
        if not verify_certificate(commit, members, "COMMIT", self.digest,
                                   epoch, height, round_):
            return False
        if self.gate == Gate.PROHIBITED:
            return False
        if self.vetoed_digest == self.digest:
            self.status = Status.VETOED
            return False
        if self.gate == Gate.PROTECTED and self.approved_digest != self.digest:
            self.status = Status.HOLD
            return False
        self.prepare_qc, self.commit_qc = prepare, commit
        self.status = Status.COMMITTED
        return True

    def execution_authorized(self, capability: bool) -> bool:
        return (self.status == Status.COMMITTED and capability
                and self.vetoed_digest != self.digest
                and (self.gate != Gate.PROTECTED
                     or self.approved_digest == self.digest))


def quorum_intersection(n: int) -> int:
    q = quorum_size(n)
    return 2 * q - n
