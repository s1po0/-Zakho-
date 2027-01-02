"""Original realistic-proportion car GLBs for the playable Zakho game.

Blender 5.3.1, real metres, Blender forward -Y (glTF forward +Z), Z-up.
Wheel empties are named wheel_FL/FR/RL/RR so Car.drive can spin them.
"""
import math
from pathlib import Path

import bpy
from mathutils import Vector

OUT = Path("public/models")


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, metallic=0.0, roughness=0.5, emission=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Metallic"].default_value = metallic
    p.inputs["Roughness"].default_value = roughness
    if emission:
        p.inputs["Emission Color"].default_value = (*emission, 1)
        p.inputs["Emission Strength"].default_value = 2.0
    return m


def mesh(name, verts, faces, mat):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.validate(); data.update()
    ob = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(ob)
    ob.data.materials.append(mat)
    return ob


def box(name, loc, dims, mat, bevel=0.05):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    ob = bpy.context.object
    ob.name = name
    ob.dimensions = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        mod = ob.modifiers.new("Soft manufactured edges", "BEVEL")
        mod.width = bevel; mod.segments = 2
    ob.data.materials.append(mat)
    return ob


def cylinder_x(name, radius, width, mat, segments=18):
    verts = []
    for x in (-width / 2, width / 2):
        for i in range(segments):
            a = i / segments * math.tau
            verts.append((x, math.cos(a) * radius, math.sin(a) * radius))
    faces = []
    for i in range(segments):
        j = (i + 1) % segments
        faces.append((i, j, segments + j, segments + i))
    faces.append(tuple(reversed(range(segments))))
    faces.append(tuple(range(segments, segments * 2)))
    return mesh(name, verts, faces, mat)


def wheel(name, x, y, z, radius, tire, rim):
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    root.location = (x, y, z)
    part = name.replace("wheel_", "")
    tire_ob = cylinder_x(part + "_tire", radius, 0.24, tire)
    rim_ob = cylinder_x(part + "_rim", radius * 0.58, 0.255, rim, 14)
    hub_ob = cylinder_x(part + "_hub", radius * 0.22, 0.27, rim, 12)
    for ob in (tire_ob, rim_ob, hub_ob):
        ob.parent = root
        ob.location = (0, 0, 0)


def cabin(paint, glass, width, length, base_z, top_z, front, rear):
    # Trapezoid greenhouse: sloped windshield and rear window, not a cube cabin.
    bw, tw = width / 2, width * 0.39
    verts = [
        (-bw, front, base_z), (bw, front, base_z), (bw, rear, base_z), (-bw, rear, base_z),
        (-tw, front + length * 0.28, top_z), (tw, front + length * 0.28, top_z),
        (tw, rear - length * 0.22, top_z), (-tw, rear - length * 0.22, top_z),
    ]
    faces = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)]
    ob = mesh("GlassGreenhouse", verts, faces, glass)
    # Roof panel is paint; the other faces remain glass.
    ob.data.materials.append(paint)
    ob.data.polygons[-1].material_index = 1
    return ob


def car(filename, kind, paint_color):
    reset()
    paint = material("MetallicPaint", paint_color, 0.72, 0.24)
    glass = material("SmokedGlass", (0.025, 0.075, 0.11), 0.35, 0.12)
    tire = material(" TireRubber".strip(), (0.018, 0.018, 0.016), 0.0, 0.92)
    rim = material("AlloyRim", (0.55, 0.58, 0.62), 0.85, 0.22)
    dark = material("BlackTrim", (0.025, 0.028, 0.03), 0.25, 0.42)
    head = material("Headlamp", (0.8, 0.88, 1.0), 0.25, 0.18, (0.65, 0.8, 1.0))
    tail = material("TailLamp", (0.55, 0.015, 0.01), 0.2, 0.25, (0.8, 0.01, 0.005))

    if kind == "suv":
        length, width, base, roof, wheel_r = 4.65, 1.95, 0.92, 1.82, 0.39
    elif kind == "hatch":
        length, width, base, roof, wheel_r = 4.15, 1.78, 0.82, 1.52, 0.34
    else:
        length, width, base, roof, wheel_r = 4.4, 1.82, 0.82, 1.46, 0.35

    # Lower body, hood and trunk have separate manufactured surfaces.
    box("Chassis", (0, 0, 0.48), (width, length * 0.94, 0.48), paint, 0.12)
    box("Hood", (0, -length * 0.31, base - 0.02), (width * 0.92, length * 0.28, 0.22), paint, 0.09)
    box("Trunk", (0, length * 0.34, base - 0.01), (width * 0.91, length * 0.22, 0.22), paint, 0.08)
    cabin(paint, glass, width * 0.88, length * 0.48, base + 0.08, roof,
          -length * 0.19, length * 0.22)
    box("RoofPanel", (0, length * 0.015, roof + 0.025), (width * 0.72, length * 0.25, 0.09), paint, 0.05)
    # Bumpers, side mirrors and lamps.
    box("FrontBumper", (0, -length * 0.48, 0.48), (width * 0.96, 0.16, 0.22), dark, 0.04)
    box("RearBumper", (0, length * 0.48, 0.48), (width * 0.96, 0.16, 0.22), dark, 0.04)
    for side in (-1, 1):
        box(f"Mirror{side}", (side * width * 0.53, -length * 0.12, base + 0.32), (0.22, 0.16, 0.12), paint, 0.035)
        box(f"Headlamp{side}", (side * width * 0.31, -length * 0.485, 0.68), (0.34, 0.055, 0.16), head, 0.025)
        box(f"TailLamp{side}", (side * width * 0.32, length * 0.485, 0.68), (0.32, 0.055, 0.15), tail, 0.025)
    for name, x, y in (("wheel_FL", -width * 0.49, -length * 0.31),
                       ("wheel_FR", width * 0.49, -length * 0.31),
                       ("wheel_RL", -width * 0.49, length * 0.31),
                       ("wheel_RR", width * 0.49, length * 0.31)):
        wheel(name, x, y, wheel_r, wheel_r, tire, rim)
    if kind == "taxi":
        box("TaxiRoofSign", (0, 0.05, roof + 0.18), (0.62, 0.28, 0.22), head, 0.04)
    if kind == "police":
        box("PoliceLightBar", (0, 0.05, roof + 0.14), (0.95, 0.25, 0.13), dark, 0.025)
        box("PoliceRed", (-0.25, 0.05, roof + 0.22), (0.38, 0.22, 0.10), tail, 0.02)
        box("PoliceBlue", (0.25, 0.05, roof + 0.22), (0.38, 0.22, 0.10), head, 0.02)
    path = OUT / filename
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", use_selection=False, export_apply=True)
    faces = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
    print(f"{filename}: {path.stat().st_size} bytes, {faces} faces")


car("family-car.glb", "sedan", (0.12, 0.28, 0.42))
car("hatchback.glb", "hatch", (0.48, 0.055, 0.035))
car("luxury-suv.glb", "suv", (0.055, 0.065, 0.075))
car("city-taxi.glb", "taxi", (0.82, 0.48, 0.025))
car("police-car-with-lights.glb", "police", (0.82, 0.84, 0.86))
