"""Prepare CC0 MakeHuman bodies for the Zakho phone renderer.

Inputs are downloaded outside the repository from the public CC0 asset pack
credited in public/models/people-credits.md. This script keeps only the selected
outfits, preserves the 53-bone skin, and writes high/low GLB variants.
Run with: LD_LIBRARY_PATH=/tmp/xstub /tmp/bpy531/bin/python scripts/optimize_cc0_people.py
"""
from pathlib import Path
import bpy

SRC = Path("/tmp/zakho-human-src")
OUT = Path("public/models")

COMMON = {"body", "eyes"}
COMMON_LO = {"body_lo", "eyes"}
FACIAL = {"teeth", "lashes"}
OUTFITS = {
    "man": ({"shirt", "trousers", "shoes", "hair_short", "beard", "vest"},
            {"shirt_lo", "trousers_lo", "shoes_lo", "hair_short_lo", "beard_lo", "vest_lo"}),
    "woman": ({"jilbab", "hijab", "shoes"},
              {"jilbab_lo", "hijab_lo", "shoes_lo"}),
    "boy": ({"cap", "shirt", "trousers", "shoes"},
            {"cap_lo", "shirt_lo", "trousers_lo", "shoes_lo"}),
}
SOURCE = {"man": "man-full.glb", "woman": "woman-full.glb", "boy": "man-full.glb"}


def import_body(kind):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SRC / SOURCE[kind]))
    arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    return arm


def style_material(ob, kind, cache):
    base = ob.name[:-3] if ob.name.endswith("_lo") else ob.name
    colours = {
        "body": (0.62, 0.42, 0.30), "eyes": (0.90, 0.88, 0.85),
        "teeth": (0.85, 0.82, 0.74), "lashes": (0.03, 0.025, 0.02),
        "hair_short": (0.05, 0.035, 0.03), "hair_long": (0.05, 0.035, 0.03),
        "beard": (0.05, 0.035, 0.03), "shoes": (0.12, 0.09, 0.07),
        "boots": (0.12, 0.09, 0.07),
        "shirt": (0.08, 0.18, 0.35) if kind == "boy" else (0.38, 0.07, 0.045),
        "trousers": (0.20, 0.14, 0.09) if kind == "boy" else (0.055, 0.065, 0.08),
        "vest": (0.16, 0.075, 0.035), "cap": (0.04, 0.07, 0.12),
        "jilbab": (0.30, 0.055, 0.075), "hijab": (0.38, 0.045, 0.065),
    }
    color = colours.get(base, (0.5, 0.5, 0.5))
    if base not in cache:
        m = bpy.data.materials.new(f"Kurdish_{base}")
        m.use_nodes = True
        m.use_backface_culling = False
        p = m.node_tree.nodes.get("Principled BSDF")
        p.inputs["Base Color"].default_value = (*color, 1)
        p.inputs["Metallic"].default_value = 0
        p.inputs["Roughness"].default_value = 0.22 if base in {"eyes", "teeth"} else 0.82
        cache[base] = m
    ob.data.materials.clear()
    ob.data.materials.append(cache[base])
    # MakeHuman uses COLOR_0 for garment/skin masks, not for display colours.
    for attr in list(ob.data.color_attributes):
        ob.data.color_attributes.remove(attr)


def prepare(kind, low=False):
    arm = import_body(kind)
    high_names, low_names = OUTFITS[kind]
    keep = (COMMON_LO if low else COMMON) | (low_names if low else high_names)
    if not low:
        keep |= FACIAL
    for ob in list(bpy.context.scene.objects):
        if ob == arm:
            continue
        if ob.type != "MESH" or ob.name not in keep:
            bpy.data.objects.remove(ob, do_unlink=True)
    # Facial blend shapes are not needed for locomotion; removing them lets the
    # high-detail meshes be decimated without losing skin weights.
    material_cache = {}
    for ob in bpy.context.scene.objects:
        if ob.type != "MESH":
            continue
        if ob.data.shape_keys:
            ob.shape_key_clear()
        if not low:
            for mod in list(ob.modifiers):
                if mod.type == "ARMATURE":
                    ob.modifiers.remove(mod)
            dec = ob.modifiers.new("Phone LOD decimation", "DECIMATE")
            dec.ratio = 0.35
            bpy.context.view_layer.objects.active = ob
            bpy.ops.object.modifier_apply(modifier=dec.name)
        if not any(m.type == "ARMATURE" for m in ob.modifiers):
            mod = ob.modifiers.new("MakeHuman skin", "ARMATURE")
            mod.object = arm
        style_material(ob, kind, material_cache)
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    for ob in bpy.context.scene.objects:
        if ob.type == "MESH":
            ob.select_set(True)
    suffix = "-lo" if low else ""
    path = OUT / f"kurdish-{kind}{suffix}.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(path), export_format="GLB", use_selection=True,
        export_animations=False, export_skins=True, export_apply=False,
    )
    vertices = sum(len(o.data.vertices) for o in bpy.context.scene.objects if o.type == "MESH")
    print(f"{path}: {path.stat().st_size} bytes, {vertices} vertices, kept={sorted(keep)}")


def prepare_motions():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SRC / "motions.glb"))
    arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    for ob in list(bpy.context.scene.objects):
        if ob != arm and ob.name != "man":
            bpy.data.objects.remove(ob, do_unlink=True)
    for action in list(bpy.data.actions):
        if action.name not in {"idle", "walk", "sprint"}:
            bpy.data.actions.remove(action)
        else:
            action.use_fake_user = True
    arm.animation_data.action = bpy.data.actions["idle"]
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    for ob in bpy.context.scene.objects:
        if ob.type == "MESH":
            ob.select_set(True)
    path = OUT / "kurdish-motions.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(path), export_format="GLB", use_selection=True,
        export_animations=True, export_animation_mode="ACTIONS",
        export_frame_range=False, export_force_sampling=True, export_skins=True,
        export_apply=False,
    )
    print(f"{path}: {path.stat().st_size} bytes, actions={[a.name for a in bpy.data.actions]}")


for kind in OUTFITS:
    prepare(kind, low=False)
    prepare(kind, low=True)
prepare_motions()
