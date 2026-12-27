"""Idempotent, lightweight bedroom finish. Run in Blender after a recoverable save."""
import bpy
import math

COLL_NAME = "HF_BEDROOM_FINISH"
coll = bpy.data.collections.get(COLL_NAME)
if coll is None:
    coll = bpy.data.collections.new(COLL_NAME)
    bpy.context.scene.collection.children.link(coll)

def material(name, color, roughness):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1.0)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
    return mat

# Rounded furniture edges without applying modifiers or changing mesh topology.
for obj in list(bpy.data.objects):
    if obj.name.startswith("HF_") and obj.type == "MESH" and obj.name not in {"HF_Floor", "HF_WallBack", "HF_WallLeft", "HF_Window", "HF_Rug"}:
        if not any(m.name == "HF_soft_edges" for m in obj.modifiers):
            bevel = obj.modifiers.new("HF_soft_edges", "BEVEL")
            bevel.width = 0.025
            bevel.segments = 2
            bevel.limit_method = "ANGLE"
            bevel.angle_limit = math.radians(30)
            bevel.show_render = True
            bevel.show_viewport = True

# Soft fabric curtains with a shallow sinusoidal fold; created once in their own collection.
if not bpy.data.objects.get("HF_Curtain_Left"):
    cloth = material("HF_Curtain_Linen", (0.62, 0.49, 0.42), 0.92)
    for side, x0 in (("Left", 0.48), ("Right", 2.52)):
        verts, faces = [], []
        width, height, folds = 0.48, 1.55, 16
        for row, z in enumerate((0.85, 2.35)):
            for i in range(folds + 1):
                x = x0 + width * i / folds
                y = 2.965 + 0.035 * math.sin(i / folds * math.pi * 8)
                verts.append((x, y, z))
        for i in range(folds):
            faces.append((i, i + 1, folds + 1 + i + 1, folds + 1 + i))
        mesh = bpy.data.meshes.new("HF_Curtain_" + side + "_Mesh")
        mesh.from_pydata(verts, [], faces)
        mesh.materials.append(cloth)
        obj = bpy.data.objects.new("HF_Curtain_" + side, mesh)
        coll.objects.link(obj)
        solid = obj.modifiers.new("HF_cloth_thickness", "SOLIDIFY")
        solid.thickness = 0.012
        sub = obj.modifiers.new("HF_curtain_smooth", "SUBSURF")
        sub.levels = 1
        sub.render_levels = 1

# Warm key/fill lights, no world rebuild or render setting changes.
for name, loc, energy, size, color in (
    ("HF_Window_Softbox", (1.5, 2.6, 2.2), 180.0, 2.4, (0.72, 0.82, 1.0)),
    ("HF_Room_Bounce", (0.0, -1.8, 2.8), 90.0, 3.0, (1.0, 0.78, 0.62)),
):
    if not bpy.data.objects.get(name):
        data = bpy.data.lights.new(name, "AREA")
        data.energy, data.shape, data.size, data.color = energy, "DISK", size, color
        obj = bpy.data.objects.new(name, data)
        coll.objects.link(obj)
        obj.location = loc
        obj.rotation_euler = (math.radians(18), 0.0, 0.0)

print("HF bedroom finish prepared:", len(coll.objects), "owned objects; existing avatar rigs untouched.")
