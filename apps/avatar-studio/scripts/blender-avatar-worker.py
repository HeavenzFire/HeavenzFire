import bpy
import json
import math
import os
import sys
from mathutils import Vector

SCHEMA = "heavenzfire.blender-blockout.v1"
RECEIPT_SCHEMA = "heavenzfire.blender-blockout-receipt.v1"

def fail(message):
    raise RuntimeError("HEAVENZFIRE_BLENDER_WORKER: " + message)

def read_input():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if "--input" not in args:
        fail("input_path_required")
    index = args.index("--input")
    if index + 1 >= len(args):
        fail("input_path_missing")
    input_path = os.path.abspath(args[index + 1])
    with open(input_path, "r", encoding="utf-8") as handle:
        data = json.load(handle)
    if data.get("schema") != SCHEMA:
        fail("input_schema_invalid")
    output_dir = os.path.abspath(data.get("outputDir", ""))
    if not output_dir or not os.path.isdir(output_dir):
        fail("output_directory_invalid")
    if os.path.commonpath([input_path, output_dir]) != output_dir:
        fail("input_path_outside_task_directory")
    display_name = data.get("displayName")
    if not isinstance(display_name, str) or not display_name.strip() or len(display_name) > 80:
        fail("display_name_invalid")
    return data, output_dir

def make_material(name, color, roughness=0.7, metallic=0.0):
    material = bpy.data.materials.new(name=name)
    material.diffuse_color = (color[0], color[1], color[2], 1.0)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (color[0], color[1], color[2], 1.0)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    return material

def make_armature():
    data = bpy.data.armatures.new("HF_Avatar_Rig")
    rig = bpy.data.objects.new("HF_Avatar_Rig", data)
    bpy.context.collection.objects.link(rig)
    rig.show_in_front = True
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bones = {
        "root": ((0, 0, 0.0), (0, 0, 0.25), None),
        "pelvis": ((0, 0, 0.82), (0, 0, 1.02), "root"),
        "spine": ((0, 0, 1.02), (0, 0, 1.30), "pelvis"),
        "chest": ((0, 0, 1.30), (0, 0, 1.55), "spine"),
        "neck": ((0, 0, 1.55), (0, 0, 1.72), "chest"),
        "head": ((0, 0, 1.72), (0, 0, 2.05), "neck"),
        "leftShoulder": ((-0.12, 0, 1.52), (-0.36, 0, 1.49), "chest"),
        "leftElbow": ((-0.36, 0, 1.49), (-0.59, 0, 1.18), "leftShoulder"),
        "leftWrist": ((-0.59, 0, 1.18), (-0.70, 0, 1.04), "leftElbow"),
        "rightShoulder": ((0.12, 0, 1.52), (0.36, 0, 1.49), "chest"),
        "rightElbow": ((0.36, 0, 1.49), (0.59, 0, 1.18), "rightShoulder"),
        "rightWrist": ((0.59, 0, 1.18), (0.70, 0, 1.04), "rightElbow"),
        "leftHip": ((-0.11, 0, 0.88), (-0.12, 0, 0.53), "pelvis"),
        "leftKnee": ((-0.12, 0, 0.53), (-0.12, 0, 0.16), "leftHip"),
        "rightHip": ((0.11, 0, 0.88), (0.12, 0, 0.53), "pelvis"),
        "rightKnee": ((0.12, 0, 0.53), (0.12, 0, 0.16), "rightHip")
    }
    edit_bones = {}
    for name, (head, tail, parent) in bones.items():
        bone = data.edit_bones.new(name)
        bone.head = head
        bone.tail = tail
        edit_bones[name] = bone
    for name, (_head, _tail, parent) in bones.items():
        if parent:
            edit_bones[name].parent = edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    rig.select_set(False)
    return rig, list(bones.keys())

def add_weighted_mesh(name, bone_name, material, rig, kind, start, end=None, scale=None, radius=0.08):
    if kind == "sphere":
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, location=start)
        obj = bpy.context.object
        obj.scale = scale
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    else:
        vector = Vector(end) - Vector(start)
        midpoint = (Vector(start) + Vector(end)) * 0.5
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=radius, depth=vector.length, location=midpoint)
        obj = bpy.context.object
        obj.rotation_euler = vector.to_track_quat("Z", "Y").to_euler()
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        bevel = obj.modifiers.new("Soft Edges", "BEVEL")
        bevel.width = min(radius * 0.22, 0.025)
        bevel.segments = 2
        obj.modifiers.new("Weighted Normals", "WEIGHTED_NORMAL")
    obj.name = name
    obj.data.materials.append(material)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    group = obj.vertex_groups.new(name=bone_name)
    if obj.data.vertices:
        group.add([vertex.index for vertex in obj.data.vertices], 1.0, "REPLACE")
    modifier = obj.modifiers.new("HF Armature", "ARMATURE")
    modifier.object = rig
    obj.parent = rig
    return obj

def add_avatar(rig, display_name):
    skin = make_material("HF Skin · Warm", (0.54, 0.31, 0.22), 0.66)
    garment = make_material("HF Garment · Indigo", (0.12, 0.13, 0.28), 0.54)
    trousers = make_material("HF Trousers · Deep Slate", (0.075, 0.085, 0.12), 0.7)
    shoes = make_material("HF Shoes", (0.035, 0.04, 0.055), 0.35, 0.08)
    parts = []
    parts.append(add_weighted_mesh("Pelvis", "pelvis", trousers, rig, "sphere", (0, 0, 0.92), scale=(0.21, 0.13, 0.15)))
    parts.append(add_weighted_mesh("Torso", "spine", garment, rig, "sphere", (0, 0, 1.25), scale=(0.25, 0.145, 0.34)))
    parts.append(add_weighted_mesh("Chest", "chest", garment, rig, "sphere", (0, 0, 1.48), scale=(0.29, 0.155, 0.19)))
    parts.append(add_weighted_mesh("Neck", "neck", skin, rig, "cylinder", (0, 0, 1.56), (0, 0, 1.76), radius=0.075))
    parts.append(add_weighted_mesh("Head", "head", skin, rig, "sphere", (0, 0, 1.91), scale=(0.145, 0.135, 0.19)))
    for side, sign in (("left", -1), ("right", 1)):
        parts.append(add_weighted_mesh(side.title() + " Upper Arm", side + "Shoulder", garment, rig, "cylinder",
            (sign * 0.19, 0, 1.50), (sign * 0.40, 0, 1.46), radius=0.085))
        parts.append(add_weighted_mesh(side.title() + " Forearm", side + "Elbow", garment, rig, "cylinder",
            (sign * 0.40, 0, 1.46), (sign * 0.61, 0, 1.16), radius=0.07))
        parts.append(add_weighted_mesh(side.title() + " Hand", side + "Wrist", skin, rig, "sphere",
            (sign * 0.70, 0, 1.05), scale=(0.065, 0.055, 0.09)))
        parts.append(add_weighted_mesh(side.title() + " Thigh", side + "Hip", trousers, rig, "cylinder",
            (sign * 0.12, 0, 0.86), (sign * 0.12, 0, 0.52), radius=0.105))
        parts.append(add_weighted_mesh(side.title() + " Calf", side + "Knee", trousers, rig, "cylinder",
            (sign * 0.12, 0, 0.52), (sign * 0.12, 0, 0.16), radius=0.075))
        parts.append(add_weighted_mesh(side.title() + " Foot", side + "Knee", shoes, rig, "sphere",
            (sign * 0.12, -0.055, 0.08), scale=(0.085, 0.16, 0.055)))
    for obj in parts:
        obj["heavenzfire_role"] = "avatar_body_part"
    rig["heavenzfire_avatar_name"] = display_name
    rig["heavenzfire_joint_count"] = len(rig.data.bones)
    return parts

def create_animation(rig, name, frames):
    animation_data = rig.animation_data_create()
    if animation_data.action:
        animation_data.action = None
    action = bpy.data.actions.new(name=name)
    animation_data.action = action
    for bone_name, keyed_frames in frames.items():
        pose_bone = rig.pose.bones.get(bone_name)
        if pose_bone is None:
            continue
        pose_bone.rotation_mode = "XYZ"
        for frame, rotation in keyed_frames:
            pose_bone.rotation_euler = tuple(math.radians(value) for value in rotation)
            pose_bone.keyframe_insert(data_path="rotation_euler", frame=frame, group=bone_name)
    track = animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 1, action)
    strip.name = name
    animation_data.action = None
    return action

def build(data, output_dir):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT" if bpy.app.version >= (4, 2, 0) else "BLENDER_EEVEE"
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 1024
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    rig, bone_names = make_armature()
    add_avatar(rig, data["displayName"])
    idle = {
        "chest": [(1, (0, 0, 0)), (24, (1.5, 0, 0)), (48, (0, 0, 0))],
        "head": [(1, (0, 0, 0)), (24, (0, 1.0, 0)), (48, (0, 0, 0))]
    }
    greet = {
        "rightShoulder": [(1, (0, 0, 0)), (8, (-35, 0, 0)), (28, (-35, 0, 0)), (40, (0, 0, 0))],
        "rightElbow": [(1, (0, 0, 0)), (8, (0, 0, 80)), (18, (0, 0, 35)), (28, (0, 0, 80)), (40, (0, 0, 0))]
    }
    create_animation(rig, "Idle", idle)
    create_animation(rig, "Greet", greet)
    scene.frame_start = 1
    scene.frame_end = 48
    scene.frame_set(1)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    blend_path = os.path.join(output_dir, "avatar.blend")
    glb_path = os.path.join(output_dir, "avatar.glb")
    fbx_path = os.path.join(output_dir, "avatar.fbx")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    bpy.ops.export_scene.gltf(
        filepath=glb_path, export_format="GLB",
        export_animations=True, export_nla_strips=True,
        export_force_sampling=True, export_skins=True,
        export_morph=True
    )
    bpy.ops.export_scene.fbx(
        filepath=fbx_path, use_selection=False,
        object_types={"ARMATURE", "MESH"},
        add_leaf_bones=False, bake_anim=True, bake_anim_use_nla_strips=True
    )
    return {
        "schema": RECEIPT_SCHEMA,
        "taskId": data["taskId"],
        "displayName": data["displayName"],
        "blenderVersion": bpy.app.version_string,
        "jointCount": len(bone_names),
        "animations": ["Idle", "Greet"],
        "files": ["avatar.blend", "avatar.glb", "avatar.fbx"]
    }

def main():
    data, output_dir = read_input()
    receipt = build(data, output_dir)
    with open(os.path.join(output_dir, "receipt.json"), "w", encoding="utf-8") as handle:
        json.dump(receipt, handle, indent=2)
        handle.write("\n")
    print("HEAVENZFIRE_BLENDER_WORKER_OK " + data["taskId"])

if __name__ == "__main__":
    main()
