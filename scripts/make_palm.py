"""Procedural Zakho palm tree built with Blender (bpy) headless, exported as GLB.

Run:  LD_LIBRARY_PATH=/tmp/xstub /tmp/bpy-venv/bin/python scripts/make_palm.py
The palm is built from code (no external assets) in real metres, +Z up,
origin at the ground — ready for ModelLibrary (U = 0.01).
"""
import math
import bpy
from mathutils import Vector

# ---------------------------------------------------------------- scene reset
bpy.ops.wm.read_factory_settings(use_empty=True)

def make_material(name, color, rough=0.85):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    return m

BARK = make_material("PalmBark", (0.36, 0.26, 0.16))
LEAF = make_material("PalmFrond", (0.16, 0.42, 0.18), rough=0.7)

def link_mesh(name, verts, faces, mat):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.validate()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.data.materials.append(mat)
    return ob

# ---------------------------------------------------------------- trunk: curved, tapering rings
SEGMENTS = 7
RINGS = []
HEIGHT = 5.2
for i in range(SEGMENTS + 1):
    t = i / SEGMENTS
    lean = 0.45 * t * t                     # gentle lean
    wob = 0.08 * math.sin(t * 9.0)          # palm trunk wobble
    r = 0.17 * (1.0 - 0.45 * t)             # taper
    ring = []
    for k in range(7):
        a = k / 7 * math.pi * 2
        ring.append(Vector((math.cos(a) * r + lean + wob * math.cos(a),
                            math.sin(a) * r,
                            t * HEIGHT)))
    RINGS.append(ring)

verts, faces = [], []
for ring in RINGS:
    verts.extend([tuple(v) for v in ring])
for i in range(SEGMENTS):
    for k in range(7):
        a = i * 7 + k
        b = i * 7 + (k + 1) % 7
        c = (i + 1) * 7 + (k + 1) % 7
        d = (i + 1) * 7 + k
        faces.append((a, b, c, d))
trunk = link_mesh("Trunk", verts, faces, BARK)
trunk.rotation_euler = (0, 0, 0)

TOP = Vector((RINGS[-1][0][0], 0, HEIGHT))

# ---------------------------------------------------------------- fronds: drooping leaf strips
def frond_mesh(name, length=2.6, width=0.34, droop=1.15, segs=6):
    verts, faces = [], []
    for i in range(segs + 1):
        t = i / segs
        y = t * length
        z = -(droop * t * t) * length * 0.55
        w = width * (1.0 - 0.75 * t) * (0.55 + 0.9 * math.sin(t * math.pi))
        verts.append((-w, y, z))
        verts.append((w, y, z))
    for i in range(segs):
        a = i * 2
        faces.append((a, a + 1, a + 3, a + 2))
    return link_mesh(name, verts, faces, LEAF)

N = 8
for i in range(N):
    ob = frond_mesh(f"Frond{i:02d}", length=2.4 + 0.5 * ((i % 3) - 1), width=0.4)
    ob.location = TOP
    ob.rotation_euler = (math.radians(-62 - (i % 3) * 14), 0, i / N * math.pi * 2 + 0.3)

# a couple of upper fronds more upright
for i in range(3):
    ob = frond_mesh(f"FrondTop{i}", length=1.9, width=0.36, droop=0.7)
    ob.location = TOP + Vector((0, 0, 0.18))
    ob.rotation_euler = (math.radians(-28), 0, i / 3 * math.pi * 2 + 1.1)

# dead fronds hanging down (nice Zakho touch)
for i in range(2):
    ob = frond_mesh(f"FrondDead{i}", length=1.7, width=0.3, droop=1.6)
    ob.location = TOP + Vector((0.05, 0, 0.1))
    ob.rotation_euler = (math.radians(-84), 0, 2.1 + i * 2.6)

# dates cluster
verts, faces = [], []
for i in range(6):
    a = i / 6 * math.pi * 2
    verts.append((TOP.x + math.cos(a) * 0.16, math.sin(a) * 0.16, HEIGHT - 0.12 - (i % 2) * 0.07))
    verts.append((TOP.x + math.cos(a) * 0.09, math.sin(a) * 0.09, HEIGHT - 0.02))
faces.append(tuple(range(12)))
dates = link_mesh("Dates", verts, faces, make_material("Dates", (0.55, 0.32, 0.1)))
dates.data.polygons[0].use_smooth = True

# ---------------------------------------------------------------- export
TOP_OBJ = None
# keep everything, export scene as one file
bpy.ops.export_scene.gltf(
    filepath="public/models/palm-tree.glb",
    export_format="GLB",
    use_selection=False,
    export_apply=True,
)
tris = 0
for ob in bpy.data.objects:
    if ob.type == "MESH":
        tris += len(ob.data.polygons)
print(f"palm-tree.glb written — objects={sum(1 for o in bpy.data.objects if o.type=='MESH')} faces={tris}")
