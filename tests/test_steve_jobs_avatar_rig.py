import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "research" / "jobs_avatar"))

from steve_jobs_rig import (
    AGE_STATE_IDS,
    AgeStateRigController,
    BONES,
    FACE_CONTROLS,
    JOINT_LIMITS,
    MOVEMENT_ACTIONS,
    NEUTRAL_POSE,
    SHARED_RIG_STRUCTURE,
    YOUNG_STEVE_STATE_ID,
    MATURE_STEVE_STATE_ID,
)


class TestSteveJobsAvatarRig(unittest.TestCase):
    def test_rig_structure_is_complete(self):
        self.assertEqual(SHARED_RIG_STRUCTURE.validate(), ())

    def test_all_bones_have_joint_limits_and_neutral_pose(self):
        self.assertEqual({bone.name for bone in BONES}, set(JOINT_LIMITS))
        self.assertEqual(set(NEUTRAL_POSE), set(JOINT_LIMITS))
        self.assertTrue(all(JOINT_LIMITS[name].contains(rotation)
                            for name, rotation in NEUTRAL_POSE.items()))

    def test_bilateral_skeleton_and_all_digits_exist(self):
        names = {bone.name for bone in BONES}
        for side in ("L", "R"):
            for part in ("shoulder", "elbow", "wrist", "hip", "knee", "ankle", "toe", "palm"):
                self.assertIn(f"{part}_{side}", names)
            for finger in ("thumb", "index", "middle", "ring", "little"):
                for segment in range(1, 4):
                    self.assertIn(f"{finger}_{segment}_{side}", names)

    def test_face_controls_cover_required_motion(self):
        for control in ("jaw_open", "lip_pucker", "brow_raise_left",
                        "eyelid_upper_left", "eye_gaze_yaw", "blink_left",
                        "expression_smile"):
            self.assertIn(control, FACE_CONTROLS)

    def test_young_and_mature_are_separate_states_with_same_rig(self):
        young = AgeStateRigController(YOUNG_STEVE_STATE_ID)
        mature = AgeStateRigController(MATURE_STEVE_STATE_ID)
        self.assertEqual(young.rig_template_id, mature.rig_template_id)
        self.assertIsNot(young.pose, mature.pose)
        self.assertIsNot(young.face, mature.face)
        young.set_face_control("expression_smile", 0.7)
        self.assertEqual(mature.face["expression_smile"], 0.0)

    def test_unknown_age_state_is_rejected(self):
        with self.assertRaises(ValueError):
            AgeStateRigController("sophia")

    def test_hand_gestures_are_supported_and_state_isolated(self):
        young = AgeStateRigController(YOUNG_STEVE_STATE_ID)
        young.set_hand_gesture("L", "point")
        young.set_hand_gesture("R", "grip")
        self.assertEqual(young.hand_gestures, {"L": "point", "R": "grip"})
        self.assertEqual(young.pose["index_1_L"], (0.0, 0.0, 0.0))
        self.assertEqual(young.pose["middle_1_R"], (75.0, 0.0, 0.0))

    def test_joint_limits_reject_invalid_pose(self):
        young = AgeStateRigController(YOUNG_STEVE_STATE_ID)
        with self.assertRaises(ValueError):
            young.apply_pose({"elbow_L": (200.0, 0.0, 0.0)})
        with self.assertRaises(ValueError):
            young.apply_pose({"not_a_joint": (0.0, 0.0, 0.0)})

    def test_face_limits_and_movement_actions_are_enforced(self):
        young = AgeStateRigController(YOUNG_STEVE_STATE_ID)
        young.set_face_control("blink_left", 1.0)
        with self.assertRaises(ValueError):
            young.set_face_control("blink_left", 2.0)
        for action in MOVEMENT_ACTIONS:
            young.set_action(action)
            self.assertEqual(young.active_action, action)
        with self.assertRaises(ValueError):
            young.set_action("unlock_identity")

    def test_age_state_registry_is_exactly_two(self):
        self.assertEqual(AGE_STATE_IDS, {YOUNG_STEVE_STATE_ID, MATURE_STEVE_STATE_ID})


if __name__ == "__main__":
    unittest.main()
