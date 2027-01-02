"""Original Zakho/Kurdistan house assets, Blender 5.3.1 headless.

Real metres, Blender front=-Y (glTF front=+Z). Detailed facades are merged and
instanced by the play world; collision footprints remain in world.ts.
"""
import math
from pathlib import Path

import bpy

OUT = Path("public/models")


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, color, metallic=0.0, roughness=0.8):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Metallic"].default_value = metallic
    p.inputs["Roughness"].default_value = roughness
    return m


def box(name, loc, dims, material, bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    ob = bpy.context.object
    ob.name = name
    ob.dimensions = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        mod = ob.modifiers.new("Soft plaster edges", "BEVEL")
        mod.width = bevel; mod.segments = 1
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.modifier_apply(modifier=mod.name)
    ob.data.materials.append(material)
    return ob


def cylinder_z(name, loc, radius, depth, material, sides=12):
    bpy.ops.mesh.primitive_cylinder_add(vertices=sides, radius=radius, depth=depth, location=loc)
    ob = bpy.context.object
    ob.name = name
    ob.data.materials.append(material)
    return ob


def window_front(x, y, z, w, h, glass, frame, sill, side=1):
    # side=-1 is the front (-Y), side=1 is the rear (+Y).
    box("WindowGlass", (x, y, z), (w, 0.07, h), glass)
    for dx in (-w / 2, w / 2):
        box("WindowFrameV", (x + dx, y - side * 0.045, z), (0.09, 0.10, h + 0.18), frame)
    for dz in (-h / 2, h / 2):
        box("WindowFrameH", (x, y - side * 0.045, z + dz), (w + 0.18, 0.10, 0.09), frame)
    box("WindowMullion", (x, y - side * 0.07, z), (0.055, 0.08, h), frame)
    box("WindowSill", (x, y - side * 0.10, z - h / 2 - 0.10), (w + 0.28, 0.24, 0.10), sill)


def window_side(x, y, z, w, h, glass, frame, sill, side=1):
    box("SideWindowGlass", (x, y, z), (0.07, w, h), glass)
    for dy in (-w / 2, w / 2):
        box("SideFrameV", (x + side * 0.045, y + dy, z), (0.10, 0.09, h + 0.18), frame)
    for dz in (-h / 2, h / 2):
        box("SideFrameH", (x + side * 0.045, y, z + dz), (0.10, w + 0.18, 0.09), frame)
    box("SideSill", (x + side * 0.10, y, z - h / 2 - 0.10), (0.24, w + 0.28, 0.10), sill)


def balcony(width, y, z, wood, metal, glass, frame):
    box("BalconySlab", (0, y, z), (width, 1.25, 0.18), wood, 0.03)
    box("BalconyRailTop", (0, y - 0.58, z + 0.85), (width, 0.08, 0.08), metal)
    for i in range(7):
        x = -width / 2 + i * width / 6
        box("BalconyBar", (x, y - 0.58, z + 0.43), (0.055, 0.055, 0.85), metal)
    box("BalconyFrenchDoor", (0, y + 0.57, z + 1.05), (1.35, 0.08, 2.0), glass)
    box("BalconyDoorFrame", (0, y + 0.52, z + 1.05), (1.52, 0.10, 2.15), frame)


def join_group(objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for ob in objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    ob = bpy.context.object
    ob.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def house(filename, width, depth, height, wall_color, variant, lod=False):
    reset()
    wall = mat("KurdistanPlaster", wall_color, 0.0, 0.9)
    stone = mat("LimestoneTrim", (0.64, 0.57, 0.43), 0.0, 0.92)
    wood = mat("WalnutDoors", (0.20, 0.095, 0.035), 0.0, 0.72)
    glass = mat("WindowGlass", (0.025, 0.09, 0.13), 0.35, 0.16)
    frame = mat("WhiteWindowFrames", (0.82, 0.80, 0.70), 0.0, 0.65)
    metal = mat("BalconyMetal", (0.08, 0.10, 0.10), 0.65, 0.35)
    roof = mat("RoofGravel", (0.30, 0.29, 0.25), 0.0, 0.98)
    tankmat = mat("WaterTank", (0.55, 0.60, 0.62), 0.35, 0.42)

    box("HouseWalls", (0, 0, height / 2), (width, depth, height), wall, 0.08)
    box("Foundation", (0, 0, 0.22), (width + 0.18, depth + 0.18, 0.44), stone, 0.04)
    # The origin stays at street level; this buried part hides terrain seams.
    box("BelowGroundFoundation", (0, 0, -1.0), (width + 0.18, depth + 0.18, 2.0), stone)
    # Front door, lintel, steps and a small entrance canopy.
    box("FrontDoor", (0, -depth / 2 - 0.07, 1.18), (1.25, 0.14, 2.25), wood)
    box("DoorLintel", (0, -depth / 2 - 0.10, 2.42), (1.65, 0.18, 0.18), stone)
    box("DoorStep", (0, -depth / 2 - 0.42, 0.12), (1.8, 0.75, 0.24), stone)
    box("EntryCanopy", (0, -depth / 2 - 0.48, 2.75), (2.1, 1.0, 0.14), roof)
    if not lod:
        box("RearDoor", (0, depth / 2 + 0.07, 1.18), (1.25, 0.14, 2.25), wood)
        box("RearDoorLintel", (0, depth / 2 + 0.10, 2.42), (1.65, 0.18, 0.18), stone)
        box("RearDoorStep", (0, depth / 2 + 0.42, 0.12), (1.8, 0.75, 0.24), stone)
    # Repeated framed windows on every storey and on every facade.
    rows = max(1, int((height - 1.5) / 2.65) + 1)
    for row in range(rows):
        z = 2.0 + row * 2.65
        if z + 0.8 > height:
            continue
        for x in (-width * 0.29, width * 0.29):
            window_front(x, -depth / 2 - 0.08, z, 1.15, 1.45, glass, frame, stone, -1)
            if not lod:
                window_front(x, depth / 2 + 0.08, z, 1.15, 1.45, glass, frame, stone, 1)
        if not lod:
            for side in (-1, 1):
                window_side(side * (width / 2 + 0.08), 0, z, 1.1, 1.35, glass, frame, stone, side)
    # One or two real balconies with rails and French doors.
    if not lod:
        for level in range(1 if variant == 0 else 2):
            z = 2.75 + level * 2.65
            if z + 1.0 < height:
                balcony(width * 0.62, -depth / 2 - 0.62, z, wood, metal, glass, frame)
    # Flat roof, parapet, stairwell and water tank: the Zakho roofline.
    box("RoofSlab", (0, 0, height + 0.10), (width + 0.15, depth + 0.15, 0.20), roof)
    for x in (-width / 2, width / 2):
        box("ParapetSide", (x, 0, height + 0.42), (0.20, depth + 0.2, 0.65), wall)
    for y in (-depth / 2, depth / 2):
        box("ParapetFront", (0, y, height + 0.42), (width + 0.2, 0.20, 0.65), wall)
    if not lod:
        box("Stairwell", (width * 0.23, depth * 0.18, height + 0.65), (1.8, 1.7, 1.1), wall, 0.04)
        cylinder_z("RoofWaterTank", (-width * 0.22, depth * 0.12, height + 0.72), 0.55, 1.15, tankmat)

    # Bake every opaque colour into COLOR_0. The exported house then needs only
    # two materials (opaque detail and glass), rather than one per small part.
    vertex = mat("KurdistanVertexColor", (0.7, 0.65, 0.55), 0.0, 0.82)
    nt = vertex.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Col"
    nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
    opaque, glazing = [], []
    for ob in list(bpy.context.scene.objects):
        if ob.type != "MESH":
            continue
        source = ob.data.materials[0]
        if source == glass:
            glazing.append(ob)
            continue
        color = source.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value
        attr = ob.data.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
        rgba = tuple(linear(c) for c in color[:3]) + (1.0,)
        for item in attr.data:
            item.color = rgba
        ob.data.materials.clear()
        ob.data.materials.append(vertex)
        opaque.append(ob)
    join_group(opaque, "ZakhoHouseDetail")
    join_group(glazing, "ZakhoHouseGlass")
    path = OUT / filename
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", use_selection=False, export_apply=True)
    faces = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
    print(f"{filename}: {path.stat().st_size} bytes, {faces} faces")


house("house-zakho-01.glb", 8.0, 7.0, 3.8, (0.72, 0.62, 0.45), 0)
house("house-zakho-02.glb", 8.0, 7.0, 6.4, (0.78, 0.70, 0.56), 1)
house("house-zakho-03.glb", 9.0, 7.5, 9.2, (0.62, 0.57, 0.48), 2)
house("house-zakho-04.glb", 10.0, 8.0, 12.0, (0.72, 0.64, 0.50), 3)
house("house-zakho-lod.glb", 8.0, 7.0, 6.4, (0.72, 0.64, 0.50), 1, lod=True)
