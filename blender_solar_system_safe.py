import bpy, math, random, os, re, json
from datetime import datetime

MIN_FREE_RAM_BYTES = 2 * 1024**3

def available_ram_bytes():
    try:
        if os.name == 'nt':
            import ctypes
            class MEMORYSTATUSEX(ctypes.Structure):
                _fields_ = [('dwLength', ctypes.c_ulong), ('dwMemoryLoad', ctypes.c_ulong),
                            ('ullTotalPhys', ctypes.c_ulonglong), ('ullAvailPhys', ctypes.c_ulonglong),
                            ('ullTotalPageFile', ctypes.c_ulonglong), ('ullAvailPageFile', ctypes.c_ulonglong),
                            ('ullTotalVirtual', ctypes.c_ulonglong), ('ullAvailVirtual', ctypes.c_ulonglong),
                            ('ullAvailExtendedVirtual', ctypes.c_ulonglong)]
            status = MEMORYSTATUSEX()
            status.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
            if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
                return None
            return int(status.ullAvailPhys)
        return int(os.sysconf('SC_AVPHYS_PAGES') * os.sysconf('SC_PAGE_SIZE'))
    except Exception:
        return None

free_ram = available_ram_bytes()
if free_ram is None or free_ram < MIN_FREE_RAM_BYTES:
    raise RuntimeError('RAM guard: require at least 2 GiB available; current bytes=' + str(free_ram))

# Safe additive build: preserve the active bedroom scene, its camera, timeline,
# render engine, avatars, and all existing objects. Solar system is also placed
# in its own scene for an isolated flythrough.
random.seed(7)
COLLECTION_NAME = "HF_SolarSystem_Collection"
SCENE_NAME = "HF_SolarSystem_Scene"
OUTPUT_DIR = r"D:\HeavenzFire\Assets\SolarSystem"
BASE_FILE = "HeavenzFire-Microscale-SolarSystem.blend"
Z = 30.0
PLANETS = [
    ("Mercury", 2.6, 0.16, (0.6, 0.55, 0.5)),
    ("Venus", 3.6, 0.28, (0.9, 0.7, 0.4)),
    ("Earth", 4.8, 0.30, (0.1, 0.35, 0.9)),
    ("Mars", 6.0, 0.22, (0.85, 0.3, 0.12)),
    ("Jupiter", 8.2, 0.85, (0.85, 0.65, 0.45)),
    ("Saturn", 10.6, 0.72, (0.9, 0.8, 0.55)),
    ("Uranus", 12.8, 0.45, (0.45, 0.85, 0.9)),
    ("Neptune", 14.8, 0.44, (0.15, 0.3, 0.95)),
]

def get_material(name, color, emission=0.0):
    material = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    if emission:
        try:
            shader.inputs["Emission Color"].default_value = (*color, 1)
            shader.inputs["Emission Strength"].default_value = emission
        except Exception:
            pass
    return material

def count_named(objects, pattern):
    return sum(1 for obj in objects if re.match(pattern, obj.name))

def measure(collection):
    objects = list(collection.objects)
    return {
        "objects": len(objects),
        "sun": count_named(objects, r"^HF_Sun(?:\.\d+)?$"),
        "planets": count_named(objects, r"^HF_(Mercury|Venus|Earth|Mars|Jupiter|Saturn|Uranus|Neptune)(?:\.\d+)?$"),
        "moons": count_named(objects, r"^HF_.*_Moon\d+(?:\.\d+)?$"),
        "ships": count_named(objects, r"^HF_Ship\d+(?:\.\d+)?$"),
        "asteroids": count_named(objects, r"^HF_Asteroid\d+(?:\.\d+)?$"),
        "stars": count_named(objects, r"^HF_Star\d+(?:\.\d+)?$"),
        "cameras": count_named(objects, r"^HF_SolarCam(?:\.\d+)?$"),
        "orbit_rings": count_named(objects, r"^HF_Orbit_(Mercury|Venus|Earth|Mars|Jupiter|Saturn|Uranus|Neptune)(?:\.\d+)?$"),
        "saturn_rings": count_named(objects, r"^HF_Saturn_Rings(?:\.\d+)?$"),
        "lights": count_named(objects, r"^HF_SunLight(?:\.\d+)?$"),
    }

def create_sphere(name, location, radius, material):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=radius, location=location, segments=48, ring_count=24)
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(material)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    return obj

def create_orbit(name, radius):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=radius, minor_radius=0.008,
        location=(0, 0, Z), major_segments=128, minor_segments=6
    )
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(get_material("HF_Orbit", (0.4, 0.7, 1.0), 0.6))
    return obj

main_scene = bpy.context.scene
original_camera = main_scene.camera
original_frame_start = main_scene.frame_start
original_frame_end = main_scene.frame_end
original_engine = main_scene.render.engine
original_layer_collection = bpy.context.view_layer.active_layer_collection
if bpy.context.mode != 'OBJECT':
    raise RuntimeError('Switch to Object Mode before running the additive solar build')
original_selected = list(bpy.context.selected_objects)
original_active = bpy.context.view_layer.objects.active

collection = bpy.data.collections.get(COLLECTION_NAME)
if collection is None:
    collection = bpy.data.collections.new(COLLECTION_NAME)
    main_scene.collection.children.link(collection)
elif collection.name not in main_scene.collection.children:
    main_scene.collection.children.link(collection)

expected = {
    "objects": 756, "sun": 1, "planets": 8, "moons": 10, "ships": 6,
    "asteroids": 220, "stars": 500, "cameras": 1, "orbit_rings": 8,
    "saturn_rings": 1, "lights": 1
}
existing_counts = measure(collection)
if existing_counts["objects"] and existing_counts != expected:
    raise RuntimeError("Existing HF solar collection is incomplete; refusing to duplicate or overwrite: " + json.dumps(existing_counts))

if existing_counts["objects"] == 0:
    layer_collection = bpy.context.view_layer.layer_collection.children.get(collection.name)
    if layer_collection is None:
        raise RuntimeError("Solar collection is not available in the active view layer")
    bpy.context.view_layer.active_layer_collection = layer_collection
    try:
        create_sphere("HF_Sun", (0, 0, Z), 1.6, get_material("HF_SunMat", (1.0, 0.55, 0.08), 4.0))
        light_data = bpy.data.lights.new("HF_SunLight", "POINT")
        light_data.energy = 8000
        light_obj = bpy.data.objects.new("HF_SunLight", light_data)
        light_obj.location = (0, 0, Z)
        collection.objects.link(light_obj)

        for index, (name, radius, size, color) in enumerate(PLANETS):
            create_orbit("HF_Orbit_" + name, radius)
            angle = index * 0.9
            x, y = radius * math.cos(angle), radius * math.sin(angle)
            create_sphere("HF_" + name, (x, y, Z), size, get_material("HF_" + name + "Mat", color, 0.15))
            moon_count = 1 if name in ("Earth", "Mars") else (4 if name in ("Jupiter", "Saturn") else 0)
            for moon_index in range(moon_count):
                moon_angle = moon_index * 1.7
                create_sphere(
                    "HF_" + name + "_Moon" + str(moon_index),
                    (x + (size + 0.35) * math.cos(moon_angle),
                     y + (size + 0.35) * math.sin(moon_angle),
                     Z + 0.1 * moon_index),
                    0.07, get_material("HF_MoonMat", (0.8, 0.8, 0.85), 0.1)
                )
            if name == "Saturn":
                bpy.ops.mesh.primitive_torus_add(
                    major_radius=1.15, minor_radius=0.16,
                    location=(x, y, Z), major_segments=96, minor_segments=8
                )
                ring = bpy.context.object
                ring.name = "HF_Saturn_Rings"
                ring.scale.z = 0.12
                ring.data.materials.append(get_material("HF_RingMat", (0.9, 0.85, 0.65), 0.3))

        for index in range(220):
            angle = random.uniform(0, 2 * math.pi)
            radius = random.uniform(6.8, 7.5)
            create_sphere(
                "HF_Asteroid" + str(index),
                (radius * math.cos(angle), radius * math.sin(angle), Z + random.uniform(-0.15, 0.15)),
                random.uniform(0.02, 0.06), get_material("HF_RockMat", (0.45, 0.4, 0.35), 0)
            )

        for index in range(500):
            theta = random.uniform(0, 2 * math.pi)
            phi = random.uniform(-1.2, 1.2)
            radius = random.uniform(35, 55)
            create_sphere(
                "HF_Star" + str(index),
                (radius * math.cos(theta) * math.cos(phi),
                 radius * math.sin(theta) * math.cos(phi),
                 Z + radius * math.sin(phi)),
                random.uniform(0.05, 0.14), get_material("HF_StarMat", (1, 1, 1), 2.0)
            )

        for index in range(6):
            angle = index * 1.05
            x, y = 5.4 * math.cos(angle), 5.4 * math.sin(angle)
            bpy.ops.mesh.primitive_cone_add(
                radius1=0.12, depth=0.55, location=(x, y, Z + 0.5),
                rotation=(math.radians(90), 0, -angle)
            )
            ship = bpy.context.object
            ship.name = "HF_Ship" + str(index)
            ship.data.materials.append(get_material("HF_ShipMat", (0.75, 0.8, 0.9), 0.8))

        camera_data = bpy.data.cameras.new("HF_SolarCam")
        camera = bpy.data.objects.new("HF_SolarCam", camera_data)
        collection.objects.link(camera)
        camera.location = (0, -22, Z + 7)
        camera.rotation_euler = (math.radians(72), 0, 0)
        camera.keyframe_insert("location", frame=1)
        camera.location = (10, -10, Z + 3)
        camera.keyframe_insert("location", frame=120)
        camera.location = (-8, 8, Z + 5)
        camera.keyframe_insert("location", frame=240)
        camera.location = (0, -22, Z + 7)
        camera.keyframe_insert("location", frame=360)
    finally:
        bpy.context.view_layer.active_layer_collection = original_layer_collection

solar_scene = bpy.data.scenes.get(SCENE_NAME) or bpy.data.scenes.new(SCENE_NAME)
if collection.name not in solar_scene.collection.children:
    solar_scene.collection.children.link(collection)
solar_camera = next((obj for obj in collection.objects if obj.name.startswith("HF_SolarCam")), None)
if solar_camera is None:
    raise RuntimeError("Solar flythrough camera missing from the additive collection")
solar_scene.camera = solar_camera
solar_scene.frame_start = 1
solar_scene.frame_end = 360
solar_scene.world = main_scene.world
try:
    solar_scene.render.engine = "BLENDER_EEVEE_NEXT"
except Exception:
    try:
        solar_scene.render.engine = "BLENDER_EEVEE"
    except Exception:
        pass
solar_scene["heavenzfire_additive_scene"] = True
solar_scene["heavenzfire_source_scene"] = main_scene.name

for selected_object in list(bpy.context.selected_objects):
    selected_object.select_set(False)
for selected_object in original_selected:
    if bpy.data.objects.get(selected_object.name) is selected_object:
        selected_object.select_set(True)
bpy.context.view_layer.objects.active = original_active

# Hard assertions: the bedroom scene's active camera/timeline/engine stay intact.
if main_scene.camera != original_camera:
    raise RuntimeError("Main bedroom camera changed; refusing to save")
if main_scene.frame_start != original_frame_start or main_scene.frame_end != original_frame_end:
    raise RuntimeError("Main bedroom timeline changed; refusing to save")
if main_scene.render.engine != original_engine:
    raise RuntimeError("Main bedroom render engine changed; refusing to save")

measured = measure(collection)
if measured != expected:
    raise RuntimeError("Solar object counts differ from the acceptance target: " + json.dumps(measured))

os.makedirs(OUTPUT_DIR, exist_ok=True)
target = os.path.join(OUTPUT_DIR, BASE_FILE)
if os.path.exists(target):
    stem, extension = os.path.splitext(BASE_FILE)
    suffix = datetime.now().strftime("%Y%m%d-%H%M%S")
    target = os.path.join(OUTPUT_DIR, stem + "-additive-" + suffix + extension)
    counter = 1
    while os.path.exists(target):
        target = os.path.join(OUTPUT_DIR, stem + "-additive-" + suffix + "-" + str(counter) + extension)
        counter += 1

bpy.ops.wm.save_as_mainfile(filepath=target, copy=True, check_existing=False)
print("HF_SOLAR_MEASURED " + json.dumps({
    "scene": SCENE_NAME,
    "collection": COLLECTION_NAME,
    "counts": measured,
    "mainSceneCameraPreserved": main_scene.camera == original_camera,
    "mainSceneTimelinePreserved": main_scene.frame_start == original_frame_start and main_scene.frame_end == original_frame_end,
    "mainSceneRenderEnginePreserved": main_scene.render.engine == original_engine,
    "savedCopy": target
}, sort_keys=True))
