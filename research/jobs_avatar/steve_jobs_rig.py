"""Rights-gated, identity-isolated movement rig structure for Steve Jobs age-states.

This is rig structure and local control data only. It does not implement a voice,
likeness, facial identity, mesh skinning, renderer integration, or authorization.
Young and mature age-states share this immutable rig template while retaining
separate state/controller instances.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, Mapping, Tuple


AUTHOR = "Zachary Dakota Hulse"
RIG_TEMPLATE_ID = "heavenzfire.steve_jobs.humanoid_rig.v1"
YOUNG_STEVE_STATE_ID = "steve_jobs.age_state.young"
MATURE_STEVE_STATE_ID = "steve_jobs.age_state.mature"
AGE_STATE_IDS = frozenset({YOUNG_STEVE_STATE_ID, MATURE_STEVE_STATE_ID})
UNITS = "degrees"
NEUTRAL_ROOT_POSITION = (0.0, 0.0, 0.0)
NEUTRAL_PELVIS_REFERENCE = (0.0, 0.95, 0.0)  # reference point, not measured center of mass


@dataclass(frozen=True)
class Bone:
    name: str
    parent: str | None
    rest_position: Tuple[float, float, float]


@dataclass(frozen=True)
class JointLimit:
    x: Tuple[float, float]
    y: Tuple[float, float]
    z: Tuple[float, float]

    def contains(self, rotation: Tuple[float, float, float]) -> bool:
        return len(rotation) == 3 and all(
            low <= value <= high
            for value, (low, high) in zip(rotation, (self.x, self.y, self.z))
        )


def _bone(name: str, parent: str | None, position: Tuple[float, float, float]) -> Bone:
    return Bone(name, parent, position)


def _build_skeleton() -> Tuple[Bone, ...]:
    bones = [
        _bone("root", None, (0.0, 0.0, 0.0)),
        _bone("pelvis", "root", (0.0, 0.95, 0.0)),
        _bone("spine_01", "pelvis", (0.0, 1.10, 0.0)),
        _bone("spine_02", "spine_01", (0.0, 1.28, 0.0)),
        _bone("chest", "spine_02", (0.0, 1.48, 0.0)),
        _bone("neck", "chest", (0.0, 1.68, 0.0)),
        _bone("head", "neck", (0.0, 1.82, 0.0)),
    ]
    for side, sign in (("L", -1.0), ("R", 1.0)):
        bones.extend(
            [
                _bone(f"clavicle_{side}", "chest", (sign * 0.12, 1.60, 0.0)),
                _bone(f"shoulder_{side}", f"clavicle_{side}", (sign * 0.22, 1.58, 0.0)),
                _bone(f"elbow_{side}", f"shoulder_{side}", (sign * 0.48, 1.34, 0.0)),
                _bone(f"wrist_{side}", f"elbow_{side}", (sign * 0.68, 1.12, 0.0)),
                _bone(f"palm_{side}", f"wrist_{side}", (sign * 0.73, 1.08, 0.02)),
                _bone(f"hip_{side}", "pelvis", (sign * 0.12, 0.90, 0.0)),
                _bone(f"knee_{side}", f"hip_{side}", (sign * 0.13, 0.50, 0.02)),
                _bone(f"ankle_{side}", f"knee_{side}", (sign * 0.13, 0.10, 0.0)),
                _bone(f"toe_{side}", f"ankle_{side}", (sign * 0.13, 0.04, 0.16)),
            ]
        )
        for finger, spread in (
            ("thumb", -0.045), ("index", -0.030), ("middle", -0.010),
            ("ring", 0.012), ("little", 0.034),
        ):
            parent = f"palm_{side}"
            for segment in range(1, 4):
                name = f"{finger}_{segment}_{side}"
                bones.append(
                    _bone(name, parent, (sign * (0.75 + 0.045 * segment), 1.06, spread))
                )
                parent = name
    return tuple(bones)


BONES = _build_skeleton()
BONE_NAMES = frozenset(b.name for b in BONES)


def _build_joint_limits() -> Dict[str, JointLimit]:
    limits: Dict[str, JointLimit] = {
        "root": JointLimit((-20, 20), (-180, 180), (-25, 25)),
        "pelvis": JointLimit((-20, 20), (-35, 35), (-20, 20)),
        "spine_01": JointLimit((-15, 15), (-20, 20), (-15, 15)),
        "spine_02": JointLimit((-15, 15), (-25, 25), (-15, 15)),
        "chest": JointLimit((-20, 20), (-35, 35), (-20, 20)),
        "neck": JointLimit((-35, 35), (-65, 65), (-40, 40)),
        "head": JointLimit((-35, 35), (-80, 80), (-45, 45)),
    }
    for side in ("L", "R"):
        limits.update({
            f"clavicle_{side}": JointLimit((-25, 25), (-25, 25), (-20, 20)),
            f"shoulder_{side}": JointLimit((-110, 110), (-100, 100), (-100, 100)),
            f"elbow_{side}": JointLimit((-5, 145), (-10, 10), (-10, 10)),
            f"wrist_{side}": JointLimit((-70, 70), (-45, 45), (-35, 35)),
            f"palm_{side}": JointLimit((-20, 20), (-30, 30), (-20, 20)),
            f"hip_{side}": JointLimit((-110, 40), (-45, 45), (-45, 45)),
            f"knee_{side}": JointLimit((0, 145), (-10, 10), (-10, 10)),
            f"ankle_{side}": JointLimit((-35, 45), (-20, 20), (-20, 20)),
            f"toe_{side}": JointLimit((-40, 60), (-10, 10), (-10, 10)),
        })
        for finger in ("thumb", "index", "middle", "ring", "little"):
            for segment in range(1, 4):
                limits[f"{finger}_{segment}_{side}"] = JointLimit(
                    (-5, 95), (-25, 25), (-25, 25)
                )
    return limits


JOINT_LIMITS: Mapping[str, JointLimit] = _build_joint_limits()
NEUTRAL_POSE: Mapping[str, Tuple[float, float, float]] = {
    name: (0.0, 0.0, 0.0) for name in JOINT_LIMITS
}

FACE_CONTROLS = frozenset({
    "jaw_open", "jaw_forward",
    "lip_pucker", "lip_funnel", "lip_corner_left", "lip_corner_right",
    "cheek_raise_left", "cheek_raise_right",
    "brow_raise_left", "brow_raise_right", "brow_furrow",
    "eyelid_upper_left", "eyelid_upper_right",
    "eyelid_lower_left", "eyelid_lower_right",
    "eye_gaze_yaw", "eye_gaze_pitch",
    "blink_left", "blink_right",
    "expression_neutral", "expression_smile", "expression_frown",
    "expression_concern", "expression_focus",
})
FACE_CONTROL_LIMITS: Mapping[str, Tuple[float, float]] = {
    name: (-1.0, 1.0) if name.startswith("eye_gaze_") else (0.0, 1.0)
    for name in FACE_CONTROLS
}
HAND_GESTURES = frozenset({"open", "grip", "point"})
MOVEMENT_ACTIONS = frozenset({"walk", "turn", "reach", "gesture", "speak", "express"})


@dataclass(frozen=True)
class RigStructure:
    template_id: str = RIG_TEMPLATE_ID
    bones: Tuple[Bone, ...] = BONES
    joint_limits: Mapping[str, JointLimit] = field(default_factory=lambda: JOINT_LIMITS)
    face_controls: frozenset[str] = FACE_CONTROLS
    hand_gestures: frozenset[str] = HAND_GESTURES
    movement_actions: frozenset[str] = MOVEMENT_ACTIONS

    def validate(self) -> Tuple[str, ...]:
        errors = []
        names = {bone.name for bone in self.bones}
        if len(names) != len(self.bones):
            errors.append("duplicate bone names")
        if set(self.joint_limits) != names:
            errors.append("each bone must have exactly one joint-limit entry")
        for bone in self.bones:
            if bone.parent is not None and bone.parent not in names:
                errors.append(f"missing parent: {bone.name}")
        axial = {"root", "pelvis", "spine_01", "spine_02", "chest", "neck", "head"}
        if not axial.issubset(names):
            errors.append("incomplete axial skeleton")
        for side in ("L", "R"):
            for part in ("clavicle", "shoulder", "elbow", "wrist", "palm",
                         "hip", "knee", "ankle", "toe"):
                if f"{part}_{side}" not in names:
                    errors.append(f"missing {part}_{side}")
            for finger in ("thumb", "index", "middle", "ring", "little"):
                for segment in range(1, 4):
                    if f"{finger}_{segment}_{side}" not in names:
                        errors.append(f"missing {finger}_{segment}_{side}")
        required_face = {
            "jaw_open", "lip_pucker", "brow_raise_left", "eyelid_upper_left",
            "eye_gaze_yaw", "blink_left", "blink_right", "expression_smile",
        }
        if not required_face.issubset(self.face_controls):
            errors.append("incomplete facial controls")
        if not {"open", "grip", "point"}.issubset(self.hand_gestures):
            errors.append("incomplete hand gesture set")
        if not {"walk", "turn", "reach", "gesture", "speak", "express"}.issubset(self.movement_actions):
            errors.append("incomplete movement action set")
        for name, limit in self.joint_limits.items():
            for low, high in (limit.x, limit.y, limit.z):
                if low > high:
                    errors.append(f"invalid joint limit: {name}")
        return tuple(errors)


SHARED_RIG_STRUCTURE = RigStructure()


class AgeStateRigController:
    """Independent mutable controls for one Steve age-state, shared rig template."""

    def __init__(self, age_state_id: str) -> None:
        if age_state_id not in AGE_STATE_IDS:
            raise ValueError("unknown Steve age-state; identity creation is not permitted")
        self.age_state_id = age_state_id
        self.rig_template_id = SHARED_RIG_STRUCTURE.template_id
        self.pose: Dict[str, Tuple[float, float, float]] = dict(NEUTRAL_POSE)
        self.face: Dict[str, float] = {name: 0.0 for name in FACE_CONTROLS}
        self.hand_gestures: Dict[str, str] = {"L": "open", "R": "open"}
        self.active_action: str | None = None

    def apply_pose(self, updates: Mapping[str, Tuple[float, float, float]]) -> None:
        for name, rotation in updates.items():
            limit = JOINT_LIMITS.get(name)
            if limit is None or not limit.contains(rotation):
                raise ValueError(f"unknown joint or rotation outside limits: {name}")
        self.pose.update(updates)

    def set_hand_gesture(self, side: str, gesture: str) -> None:
        if side not in ("L", "R") or gesture not in HAND_GESTURES:
            raise ValueError("unsupported hand side or gesture")
        for finger in ("thumb", "index", "middle", "ring", "little"):
            flex = 0.0 if gesture == "open" else 75.0
            if gesture == "point" and finger == "index":
                flex = 0.0
            if finger == "thumb" and gesture != "open":
                flex = 45.0
            for segment in range(1, 4):
                self.pose[f"{finger}_{segment}_{side}"] = (flex, 0.0, 0.0)
        self.hand_gestures[side] = gesture

    def set_face_control(self, control: str, value: float) -> None:
        if control not in FACE_CONTROL_LIMITS:
            raise ValueError(f"unknown face control: {control}")
        low, high = FACE_CONTROL_LIMITS[control]
        if not low <= value <= high:
            raise ValueError(f"face control outside allowed range: {control}")
        self.face[control] = value

    def set_action(self, action: str) -> None:
        if action not in MOVEMENT_ACTIONS:
            raise ValueError(f"unsupported movement action: {action}")
        self.active_action = action
