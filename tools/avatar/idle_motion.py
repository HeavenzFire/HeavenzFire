"""Lightweight additive idle motion for the two existing rigs; run inside Blender only."""
import bpy
import math
import time

_KEY = "HF_AVATAR_IDLE_V1"
if _KEY not in bpy.app.driver_namespace:
    _state = {"start": time.monotonic(), "base": {}, "last_blink": 0.0}
    _rigs = {
        "sophia": ("Rosey Rig", {"chest": (0.025, 0.0, 0.0), "head": (0.0, 0.012, 0.0)}),
        "ada": ("CC3_Base_Plus", {"CC_Base_Spine01": (0.022, 0.0, 0.0), "CC_Base_Head": (0.0, -0.01, 0.0)}),
    }
    for key, (obj_name, bones) in _rigs.items():
        arm = bpy.data.objects.get(obj_name)
        if not arm or arm.type != "ARMATURE":
            continue
        _state["base"][key] = {}
        for bone_name in bones:
            bone = arm.pose.bones.get(bone_name)
            if bone:
                bone.rotation_mode = "XYZ"
                _state["base"][key][bone_name] = tuple(bone.rotation_euler)
    def _tick():
        elapsed = time.monotonic() - _state["start"]
        breath = math.sin(elapsed * 1.15) * 0.012
        sway = math.sin(elapsed * 0.43) * 0.008
        for key, (obj_name, offsets) in _rigs.items():
            arm = bpy.data.objects.get(obj_name)
            if not arm or key not in _state["base"]:
                continue
            for bone_name, offset in offsets.items():
                bone = arm.pose.bones.get(bone_name)
                base = _state["base"][key].get(bone_name)
                if not bone or not base:
                    continue
                scale = breath if "chest" in bone_name.lower() or "spine" in bone_name.lower() else sway
                bone.rotation_euler = (base[0] + scale + offset[0],
                                       base[1] + sway + offset[1],
                                       base[2] + offset[2])
        # Blink only when an existing blink shape key is present; never invent eye controls.
        now = time.monotonic()
        if now - _state["last_blink"] > 4.5:
            found = False
            for obj in bpy.data.objects:
                keys = getattr(getattr(obj.data, "shape_keys", None), "key_blocks", None)
                if not keys:
                    continue
                for shape in keys:
                    name = shape.name.lower()
                    if "blink" in name or "eye_close" in name or "eyes_closed" in name:
                        shape.value = 1.0
                        found = True
            if found:
                _state["last_blink"] = now
                bpy.app.timers.register(lambda: _reset_blinks(), first_interval=0.12)
            else:
                _state["last_blink"] = now
        return 0.05
    def _reset_blinks():
        for obj in bpy.data.objects:
            keys = getattr(getattr(obj.data, "shape_keys", None), "key_blocks", None)
            if keys:
                for shape in keys:
                    if "blink" in shape.name.lower() or "eye_close" in shape.name.lower() or "eyes_closed" in shape.name.lower():
                        shape.value = 0.0
        return None
    bpy.app.driver_namespace[_KEY] = _state
    bpy.app.timers.register(_tick, first_interval=0.5, persistent=True)
    print("HF idle motion registered: low-amplitude breathing/head sway; blink only if shape keys exist.")
else:
    print("HF idle motion already registered; no duplicate timer.")
