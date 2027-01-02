"""Build small, original plant assets with Blender 5.3.1 (headless).

Run with the sandbox bpy environment:
  LD_LIBRARY_PATH=/tmp/xstub /tmp/bpy531/bin/python scripts/make_plants.py
All meshes are real metres, Z-up in Blender; glTF export converts to Y-up.
"""
import math
import random
from pathlib import Path

import bpy
from mathutils import Vector

OUT = Path("public/models")
OUT.mkdir(parents=True, exist_ok=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, roughness=0.85):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Roughness"].default_value = roughness
    return m


def mesh(name, verts, faces, mat):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.validate()
    data.update()
    ob = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(ob)
    ob.data.materials.append(mat)
    return ob


def cylinder(name, a, b, r1, r2, mat, sides=7):
    a, b = Vector(a), Vector(b)
    axis = (b - a).normalized()
    helper = Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((1, 0, 0))
    u = axis.cross(helper).normalized()
    v = axis.cross(u).normalized()
    verts = []
    for center, radius in ((a, r1), (b, r2)):
        for i in range(sides):
            angle = i / sides * math.tau
            verts.append(tuple(center + radius * (u * math.cos(angle) + v * math.sin(angle))))
    faces = []
    for i in range(sides):
        j = (i + 1) % sides
        faces.append((i, j, sides + j, sides + i))
    faces.append(tuple(reversed(range(sides))))
    faces.append(tuple(range(sides, sides * 2)))
    return mesh(name, verts, faces, mat)


def ellipsoid(name, center, scale, mat, segments=9, rings=5):
    cx, cy, cz = center
    sx, sy, sz = scale
    verts = []
    for j in range(rings + 1):
        phi = math.pi * j / rings
        for i in range(segments):
            theta = math.tau * i / segments
            verts.append((cx + sx * math.sin(phi) * math.cos(theta),
                          cy + sy * math.sin(phi) * math.sin(theta),
                          cz + sz * math.cos(phi)))
    faces = []
    for j in range(rings):
        for i in range(segments):
            ni = (i + 1) % segments
            a = j * segments + i
            b = j * segments + ni
            c = (j + 1) * segments + ni
            d = (j + 1) * segments + i
            faces.append((a, b, c, d))
    return mesh(name, verts, faces, mat)


def export(name):
    path = OUT / f"{name}.glb"
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", use_selection=False, export_apply=True)
    faces = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
    print(f"{name}.glb: {path.stat().st_size} bytes, {faces} faces")


def grass(name, blades):
    reset()
    rnd = random.Random(41 if name == "grass-clump" else 42)
    leaf = material("GrassBlade", (0.16, 0.34, 0.10), 0.9)
    verts, faces = [], []
    for i in range(blades):
        angle = rnd.random() * math.tau
        radius = rnd.random() * 0.18
        bx, by = math.cos(angle) * radius, math.sin(angle) * radius
        height = rnd.uniform(0.28, 0.58)
        width = rnd.uniform(0.018, 0.038)
        lean = rnd.uniform(0.05, 0.18)
        dx, dy = math.cos(angle), math.sin(angle)
        px, py = -dy * width, dx * width
        start = len(verts)
        segments = 3
        for j in range(segments + 1):
            t = j / segments
            w = width * (1 - t * 0.88)
            cx = bx + dx * lean * t * t
            cy = by + dy * lean * t * t
            z = height * t
            verts.extend([(cx - px * (w / width), cy - py * (w / width), z),
                          (cx + px * (w / width), cy + py * (w / width), z)])
        for j in range(segments):
            a = start + j * 2
            faces.append((a, a + 1, a + 3, a + 2))
    mesh(name, verts, faces, leaf)
    export(name)


def bush():
    reset()
    rnd = random.Random(73)
    bark = material("BushStem", (0.24, 0.15, 0.08))
    leaves = [material(f"BushLeaf{i}", c) for i, c in enumerate([
        (0.12, 0.28, 0.08), (0.18, 0.38, 0.11), (0.25, 0.43, 0.14), (0.10, 0.23, 0.07)])]
    for i in range(5):
        a = i / 5 * math.tau
        cylinder(f"Stem{i}", (0, 0, 0), (math.cos(a) * 0.25, math.sin(a) * 0.25, 0.65), 0.035, 0.018, bark, 5)
    for i in range(11):
        a = rnd.random() * math.tau
        r = rnd.uniform(0.15, 0.65)
        ellipsoid(f"LeafCluster{i}", (math.cos(a) * r, math.sin(a) * r, rnd.uniform(0.45, 1.0)),
                  (rnd.uniform(0.35, 0.62), rnd.uniform(0.32, 0.58), rnd.uniform(0.28, 0.52)),
                  leaves[i % len(leaves)], 8, 4)
    export("bush")


def tree():
    reset()
    rnd = random.Random(91)
    bark = material("TreeBark", (0.25, 0.16, 0.09), 0.95)
    leaves = [material(f"TreeLeaf{i}", c) for i, c in enumerate([
        (0.10, 0.25, 0.07), (0.16, 0.34, 0.09), (0.23, 0.40, 0.12), (0.29, 0.43, 0.15)])]
    cylinder("Trunk", (0, 0, 0), (0.12, 0.05, 4.8), 0.34, 0.16, bark, 9)
    for i in range(5):
        a = i / 5 * math.tau
        cylinder(f"Root{i}", (0, 0, 0.15), (math.cos(a) * 0.8, math.sin(a) * 0.8, 0.02), 0.11, 0.025, bark, 6)
    tips = []
    for i in range(9):
        a = i / 9 * math.tau + rnd.uniform(-0.2, 0.2)
        z = rnd.uniform(2.7, 4.5)
        length = rnd.uniform(1.5, 2.6)
        end = (math.cos(a) * length + 0.1, math.sin(a) * length, z + rnd.uniform(1.0, 2.0))
        cylinder(f"Branch{i}", (0.08, 0.03, z), end, 0.13, 0.045, bark, 7)
        tips.append(end)
    # Clustered ellipsoids make a readable broadleaf canopy without a plain sphere.
    for i, tip in enumerate(tips):
        for j in range(3):
            a = rnd.random() * math.tau
            r = rnd.uniform(0.2, 1.0)
            ellipsoid(f"Canopy{i}_{j}", (tip[0] + math.cos(a) * r, tip[1] + math.sin(a) * r, tip[2] + rnd.uniform(-0.3, 0.65)),
                      (rnd.uniform(0.75, 1.25), rnd.uniform(0.7, 1.15), rnd.uniform(0.65, 1.1)),
                      leaves[(i + j) % len(leaves)], 9, 5)
    export("real-tree")


grass("grass-clump", 14)
grass("grass-lod", 4)
bush()
tree()
