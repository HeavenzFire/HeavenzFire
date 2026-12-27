"""Idempotent, low-memory mountain-top environment for Rosey.
Run only through blender_job_client.py while the existing Blender scene is open.
Does not save, close, replace, or modify the Rosey rig/animation.
"""
import bpy, math, random
from mathutils import Vector

COLLECTION = 'HF_WORLD_MOUNTAIN_TOP'
SEED = 260126
random.seed(SEED)

# Replace only our generated environment collection; leave Rosey and all user data alone.
old = bpy.data.collections.get(COLLECTION)
if old:
    for obj in list(old.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.collections.remove(old)
col = bpy.data.collections.new(COLLECTION)
bpy.context.scene.collection.children.link(col)

def link_obj(obj):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)
    return obj

def material(name, color, roughness=0.88):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1.0)
    m.use_nodes = True
    bs = m.node_tree.nodes.get('Principled BSDF')
    if bs:
        bs.inputs['Base Color'].default_value = (*color, 1.0)
        bs.inputs['Roughness'].default_value = roughness
    return m

# Single 41x41 terrain mesh, no subdivision/displacement modifiers.
verts, faces = [], []
N, SIZE = 41, 90.0
for j in range(N):
    y = -SIZE/2 + SIZE*j/(N-1)
    for i in range(N):
        x = -SIZE/2 + SIZE*i/(N-1)
        ridge = max(0.0, (y-12.0)/33.0)
        shoulder = math.exp(-((x/22.0)**2)) * ridge
        detail = 0.28*math.sin(x*0.19)*math.cos(y*0.16) + 0.12*math.sin((x+y)*0.37)
        z = max(-1.2, shoulder*(8.0 + 1.4*math.sin(x*0.12)) + detail)
        # Keep the avatar's central staging plateau level.
        if x*x + y*y < 100.0: z = 0.0
        verts.append((x, y, z))
for j in range(N-1):
    for i in range(N-1):
        a = j*N+i
        faces.append((a, a+1, a+N+1, a+N))
mesh = bpy.data.meshes.new('HF_WORLD_TerrainMesh')
mesh.from_pydata(verts, [], faces); mesh.update()
terrain = bpy.data.objects.new('HF_WORLD_Terrain', mesh); col.objects.link(terrain)
terrain.data.materials.append(material('HF_MossyStone', (0.16,0.22,0.15)))

# Distant jagged mountain silhouettes built as small low-poly cones.
mountain_mat = material('HF_MountainSlate', (0.20,0.23,0.25))
snow_mat = material('HF_PeakSnow', (0.78,0.83,0.84), 0.72)
for idx, (x,y,r,h) in enumerate([(-31,31,12,24),(-13,38,15,30),(10,37,13,26),(31,30,11,21)]):
    bpy.ops.mesh.primitive_cone_add(vertices=9, radius1=r, radius2=0.35, depth=h, location=(x,y,h*0.42))
    peak = link_obj(bpy.context.object); peak.name=f'HF_WORLD_Peak_{idx:02d}'; peak.data.materials.append(mountain_mat)
    bpy.ops.mesh.primitive_cone_add(vertices=9, radius1=r*0.28, radius2=0.0, depth=h*0.24, location=(x,y,h*0.82))
    cap = link_obj(bpy.context.object); cap.name=f'HF_WORLD_Snow_{idx:02d}'; cap.data.materials.append(snow_mat)

# Trees and stones stay outside the 10 m avatar staging circle.
bark = material('HF_FirBark', (0.19,0.105,0.055))
foliage = material('HF_FirNeedles', (0.045,0.16,0.075))
rock_mat = material('HF_Granite', (0.31,0.33,0.32))
for i in range(18):
    angle = (2*math.pi*i/18.0) + random.uniform(-0.10,0.10)
    radius = random.uniform(15.0,34.0)
    x,y = math.cos(angle)*radius, math.sin(angle)*radius
    bpy.ops.mesh.primitive_cylinder_add(vertices=7, radius=random.uniform(0.13,0.22), depth=2.2, location=(x,y,1.1))
    trunk=link_obj(bpy.context.object); trunk.name=f'HF_WORLD_TreeTrunk_{i:02d}'; trunk.data.materials.append(bark)
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=random.uniform(0.9,1.4), radius2=0.08, depth=3.4, location=(x,y,3.0))
    crown=link_obj(bpy.context.object); crown.name=f'HF_WORLD_TreeCrown_{i:02d}'; crown.data.materials.append(foliage)
for i in range(22):
    angle=random.random()*math.tau; radius=random.uniform(11.5,39.0)
    x,y=math.cos(angle)*radius, math.sin(angle)*radius
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=random.uniform(0.25,0.85), location=(x,y,0.25))
    stone=link_obj(bpy.context.object); stone.name=f'HF_WORLD_Rock_{i:02d}'
    stone.scale=(random.uniform(0.8,1.5),random.uniform(0.7,1.3),random.uniform(0.45,0.9))
    stone.data.materials.append(rock_mat)

# Procedural sky and a single sun; use dedicated names and do not replace Rosey's lights.
world = bpy.data.worlds.get('HF_WORLD_Sky') or bpy.data.worlds.new('HF_WORLD_Sky')
world.use_nodes=True; nodes=world.node_tree.nodes; nodes.clear()
out=nodes.new('ShaderNodeOutputWorld'); bg=nodes.new('ShaderNodeBackground'); sky=nodes.new('ShaderNodeTexSky')
sky.sky_type='NISHITA'; sky.sun_elevation=math.radians(28); sky.sun_rotation=math.radians(125)
sky.air_density=1.0; sky.dust_density=1.0; sky.ozone_density=1.0
bg.inputs['Strength'].default_value=0.7
world.node_tree.links.new(sky.outputs['Color'],bg.inputs['Color']); world.node_tree.links.new(bg.outputs['Background'],out.inputs['Surface'])
bpy.context.scene.world=world
sun_data=bpy.data.lights.get('HF_WORLD_SunData') or bpy.data.lights.new('HF_WORLD_SunData','SUN')
sun_data.energy=2.2
sun=bpy.data.objects.get('HF_WORLD_Sun')
if sun is None:
    sun=bpy.data.objects.new('HF_WORLD_Sun',sun_data); col.objects.link(sun)
else:
    sun.data=sun_data
sun.rotation_euler=(math.radians(28),math.radians(-18),math.radians(125))

print('HF_WORLD_READY', {'collection':COLLECTION,'terrain_vertices':len(verts),'trees':18,'rocks':22,'peaks':4,'total_objects':len(col.objects),'roseys_preserved':True,'subdivision_modifiers':0})