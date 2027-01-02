"""Original smooth, rigged Kurdish people for the playable game.

Blender 5.3.1 headless. One vertex-coloured skinned mesh and one armature per
GLB keep the phone renderer cheap. Blender forward is -Y (glTF forward +Z).
Run with: LD_LIBRARY_PATH=/tmp/xstub /tmp/bpy531/bin/python scripts/make_people.py
"""
import math
from pathlib import Path

import bpy
from mathutils import Vector

OUT = Path("public/models")


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def vertex_material():
    m = bpy.data.materials.new("KurdishClothAndSkin")
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes.get("Principled BSDF")
    p.inputs["Roughness"].default_value = 0.72
    p.inputs["Metallic"].default_value = 0.0
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Col"
    nt.links.new(vc.outputs["Color"], p.inputs["Base Color"])
    return m


def paint(ob, color, material):
    ob.data.materials.clear()
    ob.data.materials.append(material)
    attr = ob.data.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
    rgba = tuple(linear(c) for c in color) + (1.0,)
    for item in attr.data:
        item.color = rgba
    for polygon in ob.data.polygons:
        polygon.use_smooth = True


def finish(ob, bone, color, material, parts):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    paint(ob, color, material)
    group = ob.vertex_groups.new(name=bone)
    group.add(list(range(len(ob.data.vertices))), 1.0, "REPLACE")
    parts.append(ob)


def ellipsoid(name, loc, scale, color, bone, material, parts, direction=None, segments=16, rings=10):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=1, location=loc)
    ob = bpy.context.object
    ob.name = name
    ob.scale = scale
    if direction is not None:
        ob.rotation_mode = "QUATERNION"
        ob.rotation_quaternion = Vector(direction).to_track_quat("Z", "Y")
    finish(ob, bone, color, material, parts)
    return ob


def limb(name, a, b, radius, color, bone, material, parts, radius_y=None):
    a, b = Vector(a), Vector(b)
    delta = b - a
    return ellipsoid(name, (a + b) / 2, (radius, radius_y or radius, delta.length / 2),
                     color, bone, material, parts, direction=delta)


def make_rig():
    data = bpy.data.armatures.new("KurdishSkeleton")
    arm = bpy.data.objects.new("KurdishRig", data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    specs = [
        ("root", (0, 0, 0), (0, 0, 0.20), None),
        ("pelvis", (0, 0, 0.86), (0, 0, 1.00), "root"),
        ("spine", (0, 0, 1.00), (0, 0, 1.25), "pelvis"),
        ("chest", (0, 0, 1.25), (0, 0, 1.45), "spine"),
        ("neck", (0, 0, 1.45), (0, 0, 1.55), "chest"),
        ("head", (0, 0, 1.55), (0, 0, 1.76), "neck"),
    ]
    for side, sign in (("L", -1), ("R", 1)):
        specs += [
            (f"upper_arm.{side}", (sign * 0.22, 0, 1.42), (sign * 0.40, 0, 1.16), "chest"),
            (f"forearm.{side}", (sign * 0.40, 0, 1.16), (sign * 0.46, 0, 0.91), f"upper_arm.{side}"),
            (f"hand.{side}", (sign * 0.46, 0, 0.91), (sign * 0.48, 0, 0.79), f"forearm.{side}"),
            (f"thigh.{side}", (sign * 0.11, 0, 0.90), (sign * 0.12, 0, 0.49), "pelvis"),
            (f"shin.{side}", (sign * 0.12, 0, 0.49), (sign * 0.12, 0, 0.11), f"thigh.{side}"),
            (f"foot.{side}", (sign * 0.12, 0, 0.11), (sign * 0.12, -0.20, 0.06), f"shin.{side}"),
        ]
    for name, head, tail, parent in specs:
        bone = data.edit_bones.new(name)
        bone.head = head
        bone.tail = tail
        if parent:
            bone.parent = data.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def make_body(arm, kind):
    material = vertex_material()
    parts = []
    skin = (0.64, 0.43, 0.29) if kind != "woman" else (0.72, 0.51, 0.36)
    hair = (0.035, 0.025, 0.018)
    pants = (0.075, 0.09, 0.12) if kind != "boy" else (0.20, 0.14, 0.09)
    shirt = (0.48, 0.10, 0.075) if kind == "man" else (0.12, 0.25, 0.38) if kind == "boy" else (0.40, 0.075, 0.12)
    vest = (0.16, 0.075, 0.035) if kind != "woman" else (0.30, 0.12, 0.055)
    scarf = (0.42, 0.055, 0.075) if kind == "woman" else (0.08, 0.12, 0.20)
    shoe = (0.035, 0.025, 0.018)
    gold = (0.62, 0.43, 0.12)

    # Hips, torso and a fitted traditional vest.
    ellipsoid("Hips", (0, 0, 0.94), (0.18, 0.125, 0.16), pants, "pelvis", material, parts)
    ellipsoid("Torso", (0, 0, 1.23), (0.225, 0.145, 0.29), shirt, "chest", material, parts)
    ellipsoid("VestBack", (0, 0.105, 1.23), (0.19, 0.045, 0.25), vest, "chest", material, parts)
    for sign in (-1, 1):
        ellipsoid("VestFront", (sign * 0.105, -0.135, 1.23), (0.09, 0.025, 0.245), vest, "chest", material, parts)
        for z in (1.12, 1.25, 1.38):
            ellipsoid("VestButton", (sign * 0.105, -0.165, z), (0.018, 0.012, 0.018), gold, "chest", material, parts, segments=12, rings=8)
    ellipsoid("Collar", (0, 0, 1.46), (0.105, 0.09, 0.055), shirt, "chest", material, parts)
    ellipsoid("Neck", (0, 0, 1.51), (0.065, 0.065, 0.10), skin, "neck", material, parts)

    # Head and face are separate smooth forms, all skinned to the head bone.
    ellipsoid("Face", (0, -0.012, 1.64), (0.105, 0.095, 0.14), skin, "head", material, parts)
    ellipsoid("Nose", (0, -0.105, 1.64), (0.026, 0.035, 0.035), skin, "head", material, parts, segments=12, rings=8)
    for sign in (-1, 1):
        ellipsoid("Ear", (sign * 0.105, 0, 1.64), (0.025, 0.018, 0.04), skin, "head", material, parts, segments=12, rings=8)
        ellipsoid("Eye", (sign * 0.041, -0.094, 1.68), (0.014, 0.009, 0.012), (0.025, 0.02, 0.015), "head", material, parts, segments=12, rings=8)
    if kind == "woman":
        # Headscarf cap and draped sides leave the face visible.
        ellipsoid("HeadscarfCap", (0, 0.018, 1.72), (0.125, 0.11, 0.105), scarf, "head", material, parts)
        for sign in (-1, 1):
            ellipsoid("HeadscarfSide", (sign * 0.105, 0.015, 1.59), (0.035, 0.065, 0.15), scarf, "head", material, parts)
        ellipsoid("HeadscarfDrape", (0, 0.10, 1.40), (0.15, 0.045, 0.25), scarf, "chest", material, parts)
        ellipsoid("LongTunic", (0, 0, 0.98), (0.21, 0.14, 0.30), shirt, "pelvis", material, parts)
    elif kind == "boy":
        ellipsoid("Cap", (0, 0.005, 1.75), (0.115, 0.10, 0.065), scarf, "head", material, parts)
        ellipsoid("CapPeak", (0, -0.11, 1.72), (0.10, 0.07, 0.018), scarf, "head", material, parts)
    else:
        ellipsoid("Hair", (0, 0.018, 1.72), (0.11, 0.10, 0.09), hair, "head", material, parts)
        ellipsoid("Beard", (0, -0.075, 1.57), (0.085, 0.045, 0.075), hair, "head", material, parts)

    # Arms and legs use overlapping ellipsoids, so joints stay smooth in motion.
    for side, sign in (("L", -1), ("R", 1)):
        shoulder = (sign * 0.22, 0, 1.42)
        elbow = (sign * 0.40, 0, 1.16)
        wrist = (sign * 0.46, 0, 0.91)
        hand = (sign * 0.48, 0, 0.79)
        hip = (sign * 0.11, 0, 0.90)
        knee = (sign * 0.12, 0, 0.49)
        ankle = (sign * 0.12, 0, 0.11)
        limb(f"UpperArm.{side}", shoulder, elbow, 0.070, shirt, f"upper_arm.{side}", material, parts)
        ellipsoid(f"Elbow.{side}", elbow, (0.072, 0.072, 0.072), shirt, f"forearm.{side}", material, parts, segments=16, rings=10)
        limb(f"Forearm.{side}", elbow, wrist, 0.052, skin, f"forearm.{side}", material, parts)
        ellipsoid(f"Hand.{side}", hand, (0.055, 0.045, 0.085), skin, f"hand.{side}", material, parts, segments=16, rings=10)
        limb(f"Thigh.{side}", hip, knee, 0.090, pants, f"thigh.{side}", material, parts)
        ellipsoid(f"Knee.{side}", knee, (0.082, 0.082, 0.082), pants, f"shin.{side}", material, parts, segments=16, rings=10)
        limb(f"Shin.{side}", knee, ankle, 0.064, pants, f"shin.{side}", material, parts)
        ellipsoid(f"Shoe.{side}", (sign * 0.12, -0.075, 0.065), (0.085, 0.17, 0.065), shoe, f"foot.{side}", material, parts, segments=20, rings=10)

    bpy.ops.object.select_all(action="DESELECT")
    for ob in parts:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    body = bpy.context.object
    body.name = "KurdishBody"
    mod = body.modifiers.new("Kurdish skin", "ARMATURE")
    mod.object = arm
    body.parent = arm
    return body


def animate(arm, name, frames, pose_function):
    arm.animation_data_create()
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    arm.animation_data.action = action
    for frame in frames:
        bpy.context.scene.frame_set(frame)
        for pb in arm.pose.bones:
            pb.rotation_mode = "XYZ"
            pb.rotation_euler = (0, 0, 0)
            pb.location = (0, 0, 0)
        pose_function(arm, frame)
        for pb in arm.pose.bones:
            pb.keyframe_insert(data_path="rotation_euler", frame=frame, group=pb.name)
            pb.keyframe_insert(data_path="location", frame=frame, group=pb.name)
    # Bezier handles give eased, continuous motion rather than stepped poses.
    for layer in action.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                for curve in bag.fcurves:
                    for key in curve.keyframe_points:
                        key.interpolation = "BEZIER"
    return action


def animations(arm):
    def idle(a, frame):
        t = (frame - 1) / 96 * math.tau
        a.pose.bones["chest"].rotation_euler.x = 0.018 * math.sin(t)
        a.pose.bones["head"].rotation_euler.z = 0.035 * math.sin(t * 0.5)
        for side in ("L", "R"):
            a.pose.bones[f"upper_arm.{side}"].rotation_euler.x = 0.025 * math.sin(t)

    def walk(a, frame, sprint=False):
        t = (frame - 1) / (24 if sprint else 32) * math.tau
        s = math.sin(t)
        amp = 0.88 if sprint else 0.52
        a.pose.bones["chest"].rotation_euler.x = 0.16 if sprint else 0.035
        for side, sign in (("L", 1), ("R", -1)):
            q = s * sign
            a.pose.bones[f"thigh.{side}"].rotation_euler.x = amp * q
            a.pose.bones[f"shin.{side}"].rotation_euler.x = -0.42 * max(0, -q) * (1.3 if sprint else 1)
            a.pose.bones[f"upper_arm.{side}"].rotation_euler.x = -amp * 0.85 * q
            a.pose.bones[f"forearm.{side}"].rotation_euler.x = -0.18 - 0.18 * max(0, q)
            a.pose.bones[f"foot.{side}"].rotation_euler.x = 0.12 * q

    idle_action = animate(arm, "idle", [1, 25, 49, 73, 97], idle)
    walk_action = animate(arm, "walk", [1, 9, 17, 25, 33], lambda a, f: walk(a, f))
    sprint_action = animate(arm, "sprint", [1, 7, 13, 19, 25], lambda a, f: walk(a, f, True))
    arm.animation_data.action = idle_action
    bpy.context.scene.frame_set(1)
    print("actions:", [a.name for a in (idle_action, walk_action, sprint_action)])


def make_human(filename, kind):
    reset()
    arm = make_rig()
    body = make_body(arm, kind)
    animations(arm)
    path = OUT / filename
    bpy.ops.export_scene.gltf(
        filepath=str(path), export_format="GLB", export_animations=True,
        export_animation_mode="ACTIONS", export_frame_range=False,
        export_force_sampling=True, export_skins=True, export_apply=False,
    )
    print(f"{filename}: {path.stat().st_size} bytes, vertices={len(body.data.vertices)}, bones={len(arm.data.bones)}")


make_human("kurdish-man.glb", "man")
make_human("kurdish-woman.glb", "woman")
make_human("kurdish-boy.glb", "boy")
