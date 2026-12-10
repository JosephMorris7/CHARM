"""
retarget_headless.py
---------------------
Headless (no Blender GUI needed) version of retarget_ik.py.

Run it like this, from a normal terminal (NOT inside Blender's Scripting tab):

    blender --background --python retarget_headless.py -- ^
        --character characters\robot\robot.fbx ^
        --json outputs\test_keypoints.json ^
        --output outputs\render.mp4

What changed vs. the manual retarget_ik.py:
  - No more editing JSON_PATH / ARMATURE_NAME / BONE_PREFIX by hand - they're
    now command-line arguments, and BONE_PREFIX is auto-detected from the
    imported character (scans for a bone ending in "Hips").
  - Imports the character FBX itself (you don't need to manually open Blender
    and import it first).
  - Adds a basic auto-positioned camera and light, then renders the result
    straight to an MP4 - no manual "press Play" step.

Known limitation, stated plainly: this script has been carefully reviewed but
NOT executed against a real Blender install (this environment doesn't have
Blender available to test against). The retargeting math itself is identical
to the retarget_ik.py you already tested successfully - what's new here
(FBX import, auto bone-prefix detection, camera/light setup, video render)
has only been reviewed, not run. Test it on one character first before
relying on it for your actual review.
"""

import bpy
import sys
import os
import json
import math
import argparse
import mathutils
import numpy as np
from mathutils.bvhtree import BVHTree


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    parser = argparse.ArgumentParser()
    parser.add_argument("--character", required=True, help="Path to the character .fbx file")
    parser.add_argument("--json", required=True, help="Path to the keypoints JSON from extract_pose.py")
    parser.add_argument("--output", required=True, help="Path to write the rendered .mp4 to")
    parser.add_argument("--glb_output", default=None, help="Optional: also export an animated .glb for an interactive 3D viewer")
    parser.add_argument("--bone_prefix", default=None, help="Override auto-detection, e.g. 'mixamorig:'")
    parser.add_argument("--max_frames", type=int, default=None, help="Optional: render only the first N frames (faster preview)")
    return parser.parse_args(argv)


Z_SCALE_FACTOR = 0.5
FORWARD_SPEED = 0.6
FORWARD_DIRECTION = mathutils.Vector((0, -1, 0))
SMOOTHING_WINDOW = 7

LM = {
    "NOSE": 0,
    "LEFT_SHOULDER": 11, "RIGHT_SHOULDER": 12,
    "LEFT_ELBOW": 13, "RIGHT_ELBOW": 14,
    "LEFT_WRIST": 15, "RIGHT_WRIST": 16,
    "LEFT_HIP": 23, "RIGHT_HIP": 24,
    "LEFT_KNEE": 25, "RIGHT_KNEE": 26,
    "LEFT_ANKLE": 27, "RIGHT_ANKLE": 28,
}

EMPTY_TARGETS = {
    "TGT_hips_center": ("LEFT_HIP", "RIGHT_HIP"),
    "TGT_chest_center": ("LEFT_SHOULDER", "RIGHT_SHOULDER"),
    "TGT_left_elbow": ("LEFT_ELBOW",),
    "TGT_right_elbow": ("RIGHT_ELBOW",),
    "TGT_left_wrist": ("LEFT_WRIST",),
    "TGT_right_wrist": ("RIGHT_WRIST",),
    "TGT_left_knee": ("LEFT_KNEE",),
    "TGT_right_knee": ("RIGHT_KNEE",),
    "TGT_left_ankle": ("LEFT_ANKLE",),
    "TGT_right_ankle": ("RIGHT_ANKLE",),
}


def clear_scene():
    """Start from a completely empty scene, so nothing from a previous run
    (or Blender's default cube) can interfere."""
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for block in list(bpy.data.meshes):
        if block.users == 0:
            bpy.data.meshes.remove(block)


def import_character(fbx_path):
    if fbx_path.lower().endswith((".glb", ".gltf")):
        bpy.ops.import_scene.gltf(filepath=fbx_path)       # e.g. Ready Player Me avatars (52 ARKit blendshapes)
    else:
        bpy.ops.import_scene.fbx(filepath=fbx_path)
    armature_obj = None
    for obj in bpy.context.scene.objects:
        if obj.type == 'ARMATURE':
            armature_obj = obj
            break
    if armature_obj is None:
        raise RuntimeError(f"No armature found after importing {fbx_path} - is this a rigged character?")
    return armature_obj


def detect_bone_prefix(armature_obj):
    """Scan the imported rig for a bone ending in 'Hips' and derive the
    prefix from it - removes the need to manually check the Outliner."""
    for bone in armature_obj.pose.bones:
        if bone.name.endswith("Hips"):
            prefix = bone.name[:-len("Hips")]
            print(f"Auto-detected bone prefix: '{prefix}'")
            return prefix
    raise RuntimeError(
        "Could not auto-detect the bone prefix - no bone ending in 'Hips' was "
        "found on this rig. Pass --bone_prefix explicitly."
    )


def reset_to_bind_pose(armature_obj):
    bpy.context.view_layer.objects.active = armature_obj
    prev_mode = armature_obj.mode
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.select_all(action="SELECT")
    bpy.ops.pose.transforms_clear()
    bpy.ops.object.mode_set(mode=prev_mode if prev_mode != "POSE" else "OBJECT")


def measure_character_height(armature_obj, bone_prefix):
    pbones = armature_obj.pose.bones
    head = pbones.get(bone_prefix + "Head")
    foot = pbones.get(bone_prefix + "LeftFoot")
    if head is None or foot is None:
        print("WARNING: could not find Head/LeftFoot bones for auto-scale; using XY_SCALE = 2.0")
        return 2.0
    head_world = armature_obj.matrix_world @ head.head
    foot_world = armature_obj.matrix_world @ foot.head
    height = (head_world - foot_world).length
    scale = height / 0.55
    print(f"Measured character height: {height:.3f} m -> XY_SCALE = {scale:.3f}")
    return scale


def landmark_to_local_offset(lm, xy_scale, z_scale):
    x = (lm["x"] - 0.5) * xy_scale
    y = lm["z"] * z_scale
    z = (1.0 - lm["y"]) * xy_scale
    return mathutils.Vector((x, y, z))


def midpoint_offset(landmarks, name_a, name_b, xy_scale, z_scale):
    a = landmarks[LM[name_a]]
    b = landmarks[LM[name_b]]
    return (landmark_to_local_offset(a, xy_scale, z_scale) + landmark_to_local_offset(b, xy_scale, z_scale)) / 2.0


def get_target_offset(landmarks, empty_name, xy_scale, z_scale):
    names = EMPTY_TARGETS[empty_name]
    if len(names) == 2:
        return midpoint_offset(landmarks, names[0], names[1], xy_scale, z_scale)
    return landmark_to_local_offset(landmarks[LM[names[0]]], xy_scale, z_scale)


def create_empties():
    created = {}
    for empty_name in EMPTY_TARGETS:
        obj = bpy.data.objects.new(empty_name, None)
        obj.empty_display_size = 0.08
        bpy.context.collection.objects.link(obj)
        created[empty_name] = obj
    return created


def get_bone_world_position(armature_obj, bone_name):
    pbones = armature_obj.pose.bones
    if bone_name in pbones:
        return armature_obj.matrix_world @ pbones[bone_name].head
    return mathutils.Vector((0, 0, 0))


def smooth_positions_adaptive(raw, window=7):
    """Speed-adaptive, zero-lag smoothing: a joint that is nearly still gets a wide window (kills jitter),
    a joint that is moving fast gets a narrow one (keeps hits, kicks and fast arm swings sharp)."""
    n = len(raw)
    names = list(raw[0][1].keys())
    sp = {k: [0.0] * n for k in names}
    allsp = []
    for k in names:
        for i in range(n):
            a_, b_ = raw[max(0, i - 1)][1][k], raw[min(n - 1, i + 1)][1][k]
            sp[k][i] = (b_ - a_).length / max(1, min(n - 1, i + 1) - max(0, i - 1))
        allsp += sp[k]
    allsp.sort()
    vref = allsp[len(allsp) // 2] or 1e-6
    out = []
    for i in range(n):
        d = {}
        for k in names:
            r = sp[k][max(0, i - 1)] * 0.25 + sp[k][i] * 0.5 + sp[k][min(n - 1, i + 1)] * 0.25
            q = r / vref
            half = 7 if q < 0.6 else 5 if q < 1.5 else 4 if q < 3.0 else 3 if q < 5.0 else 2
            lo, hi = max(0, i - half), min(n, i + half + 1)
            tot = mathutils.Vector((0.0, 0.0, 0.0)); wt = 0.0
            for j in range(lo, hi):
                w_ = half + 1 - abs(j - i)               # triangular weights
                tot += raw[j][1][k] * w_; wt += w_
            d[k] = tot / wt
        out.append((raw[i][0], d))
    return out


def smooth_positions(raw_positions_per_frame, window=7):
    if not raw_positions_per_frame:
        return raw_positions_per_frame
    if os.environ.get('CHARM_SMOOTH', 'box') == 'adaptive' and len(raw_positions_per_frame) > 8:
        return smooth_positions_adaptive(raw_positions_per_frame, window)
    names = list(raw_positions_per_frame[0][1].keys())
    frame_numbers = [bf for bf, _ in raw_positions_per_frame]
    n = len(raw_positions_per_frame)
    half = window // 2
    smoothed = []
    for i in range(n):
        lo, hi = max(0, i - half), min(n, i + half + 1)
        smoothed_positions = {}
        for name in names:
            total = mathutils.Vector((0.0, 0.0, 0.0))
            count = 0
            for j in range(lo, hi):
                total += raw_positions_per_frame[j][1][name]
                count += 1
            smoothed_positions[name] = total / count
        smoothed.append((frame_numbers[i], smoothed_positions))
    return smoothed


BODY_GROUND = os.environ.get('CHARM_FEET_GROUND') != '1'  # floor contact is judged on the whole body, not just the feet
FOOT_PLANT = os.environ.get('CHARM_NO_PLANT') != '1'     # stop planted feet from sliding when the person stays in place
FUSE_2D = True      # take left/right + up/down from the video image (precise), depth from the 3D estimate


def fuse_image_and_world(per_frame, dir_frames):
    """MediaPipe's 3D 'world' landmarks are good for DEPTH but their sideways / vertical positions are a
    lifted estimate, while the image-plane landmarks are what is actually seen in the video. Combine them:
    x (left-right) and z (up-down) come from the image, y (toward / away from the camera) from the 3D estimate.
    Image units are converted to metres with a per-clip scale so the two agree."""
    ratios = []
    for (_, pi), (_, pw) in zip(per_frame, dir_frames):
        hi = (pi["LH"] + pi["RH"]) / 2.0; si = (pi["LS"] + pi["RS"]) / 2.0
        hw = (pw["LH"] + pw["RH"]) / 2.0; sw = (pw["LS"] + pw["RS"]) / 2.0
        vi = si - hi; vw = sw - hw
        l2 = math.hypot(vi.x, vi.z)
        if l2 > 1e-4 and abs(vw.y) < 0.25 * vw.length and vw.length > 1e-4:
            ratios.append(vw.length / l2)
    if not ratios:
        return dir_frames
    s = sorted(ratios)[len(ratios) // 2]
    out = []
    for (f, pi), (_, pw) in zip(per_frame, dir_frames):
        hi = (pi["LH"] + pi["RH"]) / 2.0
        fused = {}
        for k, w in pw.items():
            fused[k] = mathutils.Vector(((pi[k].x - hi.x) * s, w.y, (pi[k].z - hi.z) * s))
        out.append((f, fused))
    return out


def animate_empties(data, empties, armature_obj, xy_scale, z_scale, bone_prefix, max_frames=None):
    """Positions every target joint relative to the HUMAN's own hip center
    in that exact frame, then anchors that whole configuration to the
    character's hip position.

    This replaced an earlier version that anchored each joint to the
    CHARACTER's own rest-pose location (e.g. a T-pose's outstretched arm
    position) and only added a small delta on top - which meant characters
    with a very different rest pose than "arms at sides" stayed looking
    mostly like their own default pose instead of the captured motion.
    Using the human's real hip-relative geometry every frame fixes that:
    if your arms are at your sides in the video, the character's arms end
    up near its torso too, not out in T-pose space."""
    fps_source = data.get("fps", 30)
    frames = data["frames"]
    if max_frames:
        frames = frames[:max_frames]

    char_hips_world = get_bone_world_position(armature_obj, bone_prefix + "Hips")
    first_valid_frame_index = None
    raw_positions_per_frame = []

    for frame_entry in frames:
        landmarks = frame_entry["landmarks"]
        if landmarks is None:
            continue
        blender_frame = frame_entry["frame_index"] + 1
        if first_valid_frame_index is None:
            first_valid_frame_index = frame_entry["frame_index"]

        # Where the human's own hips are THIS frame - the origin every
        # other joint gets measured from, so we capture the actual pose
        # geometry (arms near torso, etc.) rather than just motion delta.
        hip_offset = midpoint_offset(landmarks, "LEFT_HIP", "RIGHT_HIP", xy_scale, z_scale)

        seconds_elapsed = (frame_entry["frame_index"] - first_valid_frame_index) / fps_source
        forward_offset = FORWARD_DIRECTION.normalized() * (FORWARD_SPEED * seconds_elapsed)

        positions = {}
        for name in empties:
            target_offset = get_target_offset(landmarks, name, xy_scale, z_scale)
            relative_to_hip = target_offset - hip_offset
            positions[name] = char_hips_world + relative_to_hip + forward_offset
        raw_positions_per_frame.append((blender_frame, positions))

    raw_positions_per_frame = smooth_positions(raw_positions_per_frame, window=SMOOTHING_WINDOW)

    foot_names = ["TGT_left_ankle", "TGT_right_ankle"]
    for blender_frame, positions in raw_positions_per_frame:
        lowest_foot_z = min(positions[name].z for name in foot_names)
        floor_correction = -lowest_foot_z
        bpy.context.scene.frame_set(blender_frame)
        for name, obj in empties.items():
            corrected = positions[name] + mathutils.Vector((0, 0, floor_correction))
            obj.location = corrected
            obj.keyframe_insert(data_path="location", frame=blender_frame)

    if raw_positions_per_frame:
        bpy.context.scene.frame_end = raw_positions_per_frame[-1][0]
    bpy.context.scene.render.fps = int(fps_source)



# ---------------------------------------------------------------------------
# Rotation (FK) retargeting - drives the character's BONES directly
# ---------------------------------------------------------------------------
# The older approach moved IK target empties and let Blender's IK solver guess
# the bone rotations. That loses most of the motion: the torso never turns or
# leans, the hips never rotate, IK picks its own elbow/knee bend, and limbs
# only follow loosely. Here every bone gets the human's actual direction:
#   hips   <- hip line + spine direction      (twist, lean, turning)
#   spine  <- shoulder line + spine direction  (torso twist / bend, blended up the chain)
#   arms   <- shoulder->elbow, elbow->wrist
#   legs   <- hip->knee, knee->ankle, ankle->toe
# Bone lengths are the character's own, so proportions never matter.
# Only the DIRECTION of each human bone is used, so it works for any rig with
# Mixamo-style bone names.

LIMB_CHAINS = {
    # bone: (human joint A, human joint B, child bone used as the bone's rest direction)
    "LeftArm":      ("LS", "LE", "LeftForeArm"),
    "LeftForeArm":  ("LE", "LW", "LeftHand"),
    "RightArm":     ("RS", "RE", "RightForeArm"),
    "RightForeArm": ("RE", "RW", "RightHand"),
    "LeftUpLeg":    ("LH", "LK", "LeftLeg"),
    "LeftLeg":      ("LK", "LA", "LeftFoot"),
    "RightUpLeg":   ("RH", "RK", "RightLeg"),
    "RightLeg":     ("RK", "RA", "RightFoot"),
    "LeftFoot":     ("LA", "LT", "LeftToeBase"),      # optional (needs a toe bone)
    "RightFoot":    ("RA", "RT", "RightToeBase"),
    "LeftHand":     ("LW", "LF", "LeftHandMiddle1"),    # optional (needs finger bones)
    "RightHand":    ("RW", "RF", "RightHandMiddle1"),
}
SPINE_BONES = ["Spine", "Spine1", "Spine2"]
FINGER_BONE = {}
for _sd in ("Left", "Right"):
    for _fn in ("Thumb", "Index", "Middle", "Ring", "Pinky"):
        for _k in (1, 2, 3):
            FINGER_BONE[f"{_sd}Hand{_fn}{_k}"] = (_sd, f"{_fn}{_k}", f"{_sd}Hand{_fn}{_k + 1}")
FOOT_WEIGHT = 0.7   # feet are noisy in MediaPipe - blend toward the target instead of snapping


def can_use_directional(armature_obj, bone_prefix):
    names = ["Hips", "LeftArm", "LeftForeArm", "LeftHand", "RightArm", "RightForeArm", "RightHand",
             "LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot"]
    missing = [n for n in names if bone_prefix + n not in armature_obj.pose.bones]
    if missing:
        print(f"Rotation retarget unavailable (missing bones: {missing}); using the old IK method.")
    return not missing


def human_point_world(w):
    """MediaPipe WORLD landmark: metres, origin at the hips, y down, z toward/away from camera.
    Gives much better depth than the image-plane z. -> +X right, +Z up, -Y toward camera."""
    return mathutils.Vector((w["x"], w["z"], -w["y"]))


def human_point(lm, aspect):
    """Human joint in 'frame-height units' (x scaled by aspect so x and y share a unit).
    +X right, +Z up, -Y toward the camera - same axes the character lives in."""
    return mathutils.Vector(((lm["x"] - 0.5) * aspect,
                             lm["z"] * aspect * Z_SCALE_FACTOR,
                             1.0 - lm["y"]))


def _frame(side_axis, up_axis):
    u = up_axis.normalized()
    x = side_axis - u * side_axis.dot(u)
    x = x.normalized() if x.length > 1e-6 else mathutils.Vector((1, 0, 0))
    y = u.cross(x)
    return mathutils.Matrix(((x.x, y.x, u.x), (x.y, y.y, u.y), (x.z, y.z, u.z)))



def find_bad_frames(frames, aspect):
    """Frames where the pose estimator clearly failed (tumbling / upside-down body: collapsed torso, left and
    right limbs of different length in 3D, joints it can't see). Returns a list of booleans."""
    n = len(frames); bad = [False] * n
    tl = []
    for fe in frames:
        l = fe.get("landmarks")
        if not l:
            tl.append(None); continue
        sx = (l[11]["x"] + l[12]["x"]) / 2; sy = (l[11]["y"] + l[12]["y"]) / 2
        hx = (l[23]["x"] + l[24]["x"]) / 2; hy = (l[23]["y"] + l[24]["y"]) / 2
        tl.append(math.hypot((sx - hx) * aspect, sy - hy))
    vals = sorted(t for t in tl if t)
    med = vals[len(vals) // 2] if vals else 0
    BONES_ = ((11, 13), (13, 15), (12, 14), (14, 16), (23, 25), (25, 27), (24, 26), (26, 28), (11, 23), (12, 24))
    def _bl(fe):
        w = fe.get("world")
        return [math.dist((w[a]["x"], w[a]["y"], w[a]["z"]), (w[b]["x"], w[b]["y"], w[b]["z"])) for a, b in BONES_] if w else None
    bls = [_bl(fe) for fe in frames]
    refs = []
    for k in range(len(BONES_)):
        col = sorted(b[k] for b in bls if b)
        refs.append(col[len(col) // 2] if col else 1.0)
    for i, fe in enumerate(frames):
        l = fe.get("landmarks")
        if not l or tl[i] is None:
            bad[i] = True; continue
        # bone lengths in 3D must stay constant; when they don't (and the torso is sideways/upside-down) the pose is garbage
        dev = sum(abs(b / max(r, 1e-6) - 1) for b, r in zip(bls[i], refs)) / len(refs) if bls[i] else 0.0
        torso_dy = (l[11]["y"] + l[12]["y"]) / 2 - (l[23]["y"] + l[24]["y"]) / 2      # > -0.02: shoulders not above hips
        if dev > 0.17 or (dev > 0.12 and torso_dy > -0.02):
            bad[i] = True; continue
        core = sum(l[k].get("visibility", 1.0) for k in (11, 12, 23, 24, 25, 26)) / 6
        asym = 0.0
        w = fe.get("world")
        if w:
            for a, b, c, d in ((23, 25, 24, 26), (25, 27, 26, 28), (11, 13, 12, 14), (13, 15, 14, 16)):
                l1 = math.dist((w[a]["x"], w[a]["y"], w[a]["z"]), (w[b]["x"], w[b]["y"], w[b]["z"]))
                l2 = math.dist((w[c]["x"], w[c]["y"], w[c]["z"]), (w[d]["x"], w[d]["y"], w[d]["z"]))
                asym += abs(l1 - l2) / max(l1 + l2, 1e-6)
            asym /= 4
        collapsed = med > 0 and tl[i] < 0.45 * med
        bad[i] = collapsed or core < 0.45 or asym > 0.22
    bad = [bad[i] or (i > 0 and bad[i - 1] and i + 1 < n and bad[min(n - 1, i + 2)]) for i in range(n)]
    # a lone good frame inside a bad run is not trustworthy either
    for i in range(1, n - 1):
        if not bad[i] and bad[i - 1] and bad[i + 1]:
            bad[i] = True
    return bad


def _torso_angle(d):
    """Image-plane lean of the torso: 0 = shoulders straight above hips, + = leaning to +X (radians)."""
    sx = (d["LS"].x + d["RS"].x) / 2; sz = (d["LS"].z + d["RS"].z) / 2
    hx = (d["LH"].x + d["RH"].x) / 2; hz = (d["LH"].z + d["RH"].z) / 2
    return math.atan2(sx - hx, sz - hz)


def _rotate_xz(d, delta):
    """Rotate every joint about the hip centre in the image plane (x right, z up)."""
    cx = (d["LH"].x + d["RH"].x) / 2; cz = (d["LH"].z + d["RH"].z) / 2
    c, s_ = math.cos(delta), math.sin(delta)
    out = {}
    for k, v in d.items():
        x, z = v.x - cx, v.z - cz
        out[k] = mathutils.Vector((cx + x * c + z * s_, v.y, cz - x * s_ + z * c))
    return out


def unwrapped_torso_angles(per_frame):
    th = []; last = None
    for _, d in per_frame:
        a = _torso_angle(d)
        if last is None:
            th.append(a)
        else:
            dd = (a - last + math.pi) % (2 * math.pi) - math.pi
            th.append(th[-1] + dd)
        last = a
    return th


def _yaw_xy(d, psi):
    """Rotate every joint about the vertical axis through the hip centre."""
    cx = (d["LH"].x + d["RH"].x) / 2; cy = (d["LH"].y + d["RH"].y) / 2
    c, s_ = math.cos(psi), math.sin(psi)
    out = {}
    for k, v in d.items():
        x, y = v.x - cx, v.y - cy
        out[k] = mathutils.Vector((cx + x * c - y * s_, cy + x * s_ + y * c, v.z))
    return out


def _hip_centre(d):
    return (d["LH"] + d["RH"]) / 2


def _smooth01(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def _tuck(d, w):
    """Blend the pose toward a tucked somersault (knees to chest, hands on the shins). Done in the body's own
    frame (up u from hips to shoulders, forward f), so it works at any rotation."""
    if w <= 1e-3:
        return d
    V_ = mathutils.Vector
    H = _hip_centre(d); S_ = (d["LS"] + d["RS"]) / 2
    u = S_ - H
    if u.length < 1e-6:
        return d
    u = u.normalized()
    l = d["LS"] - d["RS"]
    l = l - u * l.dot(u)
    if l.length < 1e-6:
        return d
    l = l.normalized()
    f = l.cross(u).normalized()                                  # left x up = forward (right-handed: up x forward = left)
    lt = ((d["LH"] - d["LK"]).length + (d["RH"] - d["RK"]).length) / 2
    ls = ((d["LK"] - d["LA"]).length + (d["RK"] - d["RA"]).length) / 2
    lu = ((d["LS"] - d["LE"]).length + (d["RS"] - d["RE"]).length) / 2
    lf = ((d["LE"] - d["LW"]).length + (d["RE"] - d["RW"]).length) / 2
    hw = (d["LH"] - d["RH"]).length / 2
    out = dict(d)
    for sd, sg in (("L", 1.0), ("R", -1.0)):
        side = l * (sg * 0.55 * hw)
        K = H + side + f * (0.55 * lt) + u * (0.75 * lt)
        A = K - u * (0.8 * ls) - f * (0.5 * ls)
        Wr = (K + A) / 2 + l * (sg * 0.1 * hw)
        Sh = d[sd + "S"]
        E = Sh + (Wr - Sh) * (lu / max(lu + lf, 1e-6)) + l * (sg * 0.25 * lu) + f * (0.1 * lu)
        for key, tgt in ((sd + "K", K), (sd + "A", A), (sd + "E", E), (sd + "W", Wr)):
            out[key] = d[key] * (1 - w) + tgt * w
        out[sd + "T"] = d[sd + "T"] + (out[sd + "A"] - d[sd + "A"])
        out[sd + "F"] = d[sd + "F"] + (out[sd + "W"] - d[sd + "W"])
    return out


_FLIP_FRAMES = set()


def synthesize_flips(series_list, th, bad, raw_centre, inverted, leg_len, max_gap=90):
    """Flips / somersaults. MediaPipe is useless while the body is upside-down, but (a) the torso lean angle is
    still readable for the first part of the rotation, and (b) the overall position of the tangled skeleton
    still follows the body. So for each unreadable run holding a big rotation:
      - the body is turned side-on (a flip happens in the camera plane, about the shoulder line),
      - it is spun a full turn at constant angular speed in that plane,
      - the root follows the measured arc of the body (the jump), blended into the good poses at both ends."""
    n = len(th)
    flips = 0
    last_end = -10 ** 9
    zs_sorted = sorted(v.z for v in raw_centre)
    z_stand = zs_sorted[len(zs_sorted) // 2]                    # typical body height in the clip
    i = 0
    while i < n:
        if not bad[i]:
            i += 1; continue
        j = i
        while j < n and bad[j]:
            j += 1
        a, b = i - 1, j
        if os.environ.get('CHARM_DBGFLIP'):
            print('RUN', i, j, (j - i), 'exc', round(math.degrees(max((th[k] - th[a] for k in range(i, j)), key=abs)),0) if a >= 0 else None, flush=True)
        if a >= 0 and b < n and 8 <= (j - i) <= max_gap:
            win = range(max(0, i - 8), min(n, j + 8))
            n_inv = sum(1 for k in win if inverted[k] > 0.005)
            peak = max(win, key=lambda k: inverted[k])
            # a somersault has the shoulders BELOW the hips for a while; a crouch / stumble / landing does not
            rise = max(raw_centre[k].z for k in win) - z_stand
            airborne = rise >= 0.25 * leg_len                 # a somersault takes the body clearly above its normal height
            cool = i - last_end > 50                           # one somersault at a time (a landing is not a new one)
            # which way is it turning? the torso lean is still readable on the way in
            trend = th[peak] - th[max(0, i - 30)]
            if abs(trend) >= math.radians(40):
                dirn = 1.0 if trend > 0 else -1.0
            else:
                dirn = 1.0 if th[a] - th[max(0, a - 8)] >= 0 else -1.0
            # where did the rotation start? walk back from the run while the lean keeps going the same way
            k0 = a
            while k0 > 0 and a - k0 < 60 and (th[k0] - th[k0 - 1]) * dirn >= -0.02:
                k0 -= 1
            pre = abs(th[a] - th[k0])
            run_exc = th[peak] - th[k0]
            if os.environ.get('CHARM_DBGFLIP'):
                print('  cand', i, j, 'inv', n_inv, 'pre', round(math.degrees(pre)), 'rise/leg', round(rise / max(leg_len, 1e-6), 2), 'cool', cool, 'dir', dirn, flush=True)
            if n_inv >= 5 and airborne and cool:
                turns = 2 if abs(run_exc) > math.radians(270) else 1
                tot = dirn * 2 * math.pi * turns                    # full rotation measured from the upright start
                th_start, th_end = th[a], th[k0] + tot
                th_half = th[k0] + tot / 2.0                      # upside-down: the moment the shoulders are lowest
                use_peak = i < peak < j - 2 and (th_half - th_start) * dirn > 0
                # head goes backwards in a backflip: theta falling => head to -X => body faces +X
                des_left = (0.0, 1.0) if tot < 0 else (0.0, -1.0)
                # measured arc of the body, median-filtered; edges matched to the good poses
                rc = [raw_centre[k] for k in range(n)]
                half = 3
                med = [sorted(rc[max(0, k - half):k + half + 1], key=lambda v: v.z)[len(rc[max(0, k - half):k + half + 1]) // 2]
                       for k in range(n)]
                hip_a = _hip_centre(series_list[0][a][1]); hip_b = _hip_centre(series_list[0][b][1])
                off_a = hip_a - med[a]; off_b = hip_b - med[b]
                for k in range(i, j):
                    t = (k - a) / float(b - a)
                    w = _smooth01(min(t, 1 - t) / 0.2)
                    if use_peak:                                    # anchor: upside-down exactly when the shoulders are lowest
                        if k <= peak:
                            u_ = (k - a) / float(max(peak - a, 1)); target = th_start + (th_half - th_start) * u_
                        else:
                            u_ = (k - peak) / float(max(b - peak, 1)); target = th_half + (th_end - th_half) * u_
                    else:
                        target = th_start + (th_end - th_start) * t
                    for si, ser in enumerate(series_list):
                        d = ser[k][1]
                        cur_l = d["LS"] - d["RS"]
                        if math.hypot(cur_l.x, cur_l.y) > 1e-4:
                            psi = math.atan2(des_left[1], des_left[0]) - math.atan2(cur_l.y, cur_l.x)
                            psi = (psi + math.pi) % (2 * math.pi) - math.pi
                            d = _yaw_xy(d, psi * w)
                        if os.environ.get('CHARM_NO_TUCK') != '1':
                            d = _tuck(d, _smooth01(t / 0.25) * _smooth01((1 - t) / 0.25))
                        d = _rotate_xz(d, target - _torso_angle(d))
                        if si == 0:                                    # image-based series carries the root position
                            want = med[k] + off_a * (1 - t) + off_b * t
                            sh = want - _hip_centre(d)
                            sh.y = 0.0
                            d = {kk: vv + sh for kk, vv in d.items()}
                        ser[k] = (ser[k][0], d)
                _FLIP_FRAMES.update(range(max(0, i - 4), min(n, j + 4)))
                last_end = j
                print(f"Flip: somersault in frames {i}-{j} (upside-down at frame {peak})", flush=True)
                flips += 1
        i = j
    return flips


def bridge_bad(series, bad, max_gap=90):
    """Replace runs of bad frames by a smooth blend between the neighbouring good frames."""
    n = len(series); i = 0; fixed = 0
    while i < n:
        if not bad[i]:
            i += 1; continue
        j = i
        while j < n and bad[j]:
            j += 1
        a, b = i - 1, j                            # good neighbours (may be missing at the ends)
        if (a >= 0 or b < n) and (j - i) <= max_gap:
            for k in range(i, j):
                if a >= 0 and b < n:
                    t = (k - a) / float(b - a); t = t * t * (3 - 2 * t)
                    src = {nm: series[a][1][nm] * (1 - t) + series[b][1][nm] * t for nm in series[a][1]}
                else:
                    src = dict(series[a if a >= 0 else b][1])
                series[k] = (series[k][0], src)
                fixed += 1
        i = j
    return fixed


def measure_body(armature_obj, P, rest_head, up_arm, side_rest, fwd_rest):
    """Measure how thick this character's torso, arms and head really are (from its mesh, in the rest pose), so
    the arms can be kept OUT of the body. A bulky character (Hulk) has a much wider chest than the skeleton suggests,
    so an arm that points exactly where the human's arm points can end up inside the chest or head."""
    try:
        W_inv = armature_obj.matrix_world.inverted()
        names = {P + n for n in ("Spine", "Spine1", "Spine2", "LeftArm", "LeftForeArm", "RightArm", "RightForeArm", "Head")}
        torso, arm, head = [], [], []
        for ob in bpy.data.objects:
            if ob.type != 'MESH':
                continue
            if not any(m.type == 'ARMATURE' and m.object == armature_obj for m in ob.modifiers) and ob.parent != armature_obj:
                continue
            vg = {g.index: g.name for g in ob.vertex_groups}
            M = W_inv @ ob.matrix_world
            for v in ob.data.vertices:
                if not v.groups:
                    continue
                g = max(v.groups, key=lambda e: e.weight)
                nme = vg.get(g.group)
                if nme not in names or g.weight < 0.5:
                    continue
                co = M @ v.co
                if nme.endswith(("Spine", "Spine1", "Spine2")):
                    torso.append(co)
                elif nme.endswith("Head"):
                    head.append(co)
                elif nme.endswith("ForeArm"):
                    arm.append((co, nme))
        if len(torso) < 50:
            return None
        hips_h, neck_h = rest_head[P + "Hips"], rest_head[P + "Neck"] if (P + "Neck") in rest_head else rest_head[P + "Head"]
        c0 = (rest_head[P + "LeftArm"] + rest_head[P + "RightArm"]) / 2.0
        sd = [abs((v - c0).dot(side_rest)) for v in torso]
        fw = [(v - c0).dot(fwd_rest) for v in torso]
        sd.sort(); fw.sort()
        q = lambda a, f: a[min(len(a) - 1, int(f * len(a)))]
        f0 = 0.5 * (q(fw, 0.05) + q(fw, 0.95))
        info = {"a": q(sd, 0.92), "b": 0.5 * (q(fw, 0.95) - q(fw, 0.05)), "f0": f0, "r_arm": 0.0, "head": None}
        rs = []
        for co, nme in arm:
            sh = rest_head[P + ("LeftForeArm" if nme.startswith(P + "Left") else "RightForeArm")]
            el = rest_head[P + ("LeftHand" if nme.startswith(P + "Left") else "RightHand")] if (P + "LeftHand") in rest_head else sh + side_rest * 0.1
            ax = el - sh
            if ax.length < 1e-6:
                continue
            t = max(0.0, min(1.0, (co - sh).dot(ax) / (ax.length ** 2)))
            rs.append((co - (sh + ax * t)).length)
        if rs:
            rs.sort()
            info["r_arm"] = min(q(rs, 0.5), 0.5 * info["a"])
        if len(head) > 30:
            hc = rest_head[P + "Head"]
            hh = [(v - hc) for v in head]
            side_ = sorted(abs(d.dot(side_rest)) for d in hh)
            info["head"] = {"w": q(side_, 0.9)}
        print(f"Body measured from the mesh: torso half-width {info['a']:.3f} m, half-depth {info['b']:.3f} m, "
              f"arm radius {info['r_arm']:.3f} m" + (f", head half-width {info['head']['w']:.3f} m" if info["head"] else ""), flush=True)
        return info
    except Exception as ex:
        print("Body measurement skipped:", ex, flush=True)
        return None


def _stab_side(prev, new, fallback, up, ok, max_step):
    """Stabilise a torso side axis (left - right) about the up axis. When the line is unreadable (shoulders edge-on to
    the camera: ok == False) use the fallback (hip line) or hold the previous value, and never turn faster than
    max_step radians per frame. This stops the body snapping / flipping during a fast spin."""
    def flat(v):
        v = v - up * v.dot(up)
        return v.normalized() if v.length > 1e-6 else None
    n = flat(new) if ok else None
    if n is None and fallback is not None:
        n = flat(fallback)
    if n is None:
        return prev if prev is not None else new
    if prev is None:
        return n
    pv = flat(prev)
    if pv is None:
        return n
    ang = pv.angle(n, 0.0)
    if ang > max_step:
        n = pv.slerp(n, max_step / ang)
    return n


def push_out_of_torso(start, d, length, body, hips_p, neck_p, side_t, fwd_t, max_turn=1.35):
    """If the arm segment start -> start + d*length would end up inside the torso ellipse, turn it (the least
    possible) so its far end sits just outside. Returns the new unit direction."""
    axis = neck_p - hips_p
    alen2 = axis.dot(axis)
    if alen2 < 1e-9:
        return d
    a0 = body["a"] + 1.0 * body["r_arm"]
    b0 = body["b"] + 1.0 * body["r_arm"]
    best = d
    for frac in (1.0, 0.8, 0.6, 0.4, 0.2):
        pt = start + d * (length * frac)
        s = (pt - hips_p).dot(axis) / alen2
        if s <= -0.45 or s >= 1.05:
            continue
        # below the waist the pelvis / upper thighs are wider than the spine mesh we measured: widen the ellipse so
        # hands resting on or crossing the hips and thighs stay outside the body too
        wide = 1.0 + 0.35 * max(0.0, min(1.0, (0.15 - s) / 0.35))
        a, b = a0 * wide, b0 * wide
        cen = hips_p + axis * s
        r = pt - cen
        u = r.dot(side_t) / a
        v = (r.dot(fwd_t) - body["f0"]) / b
        qd = u * u + v * v
        if qd >= 1.0:
            continue
        n = math.sqrt(qd)
        if n < 1e-4:
            u, v, n = 0.0, 1.0, 1.0
        k = 1.0 / n
        tgt = cen + side_t * (u * k * a) + fwd_t * (body["f0"] + v * k * b) + axis * 0.0
        tgt = tgt + (pt - cen) * 0.0
        nd = (tgt - start)
        if nd.length < 1e-6:
            continue
        nd.normalize()
        ang = d.angle(nd, 0.0)
        if ang > max_turn:
            nd = d.slerp(nd, max_turn / ang)
        d = nd
        best = d
    return best


def animate_fk(data, empties, armature_obj, bone_prefix, max_frames=None):
    Q, M, V = mathutils.Quaternion, mathutils.Matrix, mathutils.Vector
    fps_source = data.get("fps", 30)
    aspect = float(data.get("width", 1)) / float(data.get("height", 1) or 1)
    frames = data["frames"][:max_frames] if max_frames else data["frames"]

    W = armature_obj.matrix_world
    Wrot_inv = W.to_quaternion().to_matrix().inverted()       # world axes -> armature axes
    up_arm = Wrot_inv @ V((0, 0, 1))

    bones = armature_obj.data.bones
    pbones = armature_obj.pose.bones
    P = bone_prefix
    rest_rot, rest_head = {}, {}
    for b in bones:
        ml = b.matrix_local
        rest_rot[b.name] = ml.to_quaternion().to_matrix()
        rest_head[b.name] = ml.translation.copy()
    nm = lambda n: P + n
    parent_of = {b.name: (b.parent.name if b.parent else None) for b in bones}
    order = []                                   # parents before children
    def visit(n):
        if n in order:
            return
        if parent_of[n]:
            visit(parent_of[n])
        order.append(n)
    def under_shoulder(n):
        while n:
            short_ = n[len(P):] if n.startswith(P) else n
            if short_ in ("LeftShoulder", "RightShoulder"):
                return True
            n = parent_of[n]
        return False
    for b in bones:                              # everything except the arms first ...
        if not under_shoulder(b.name):
            visit(b.name)
    for b in bones:                              # ... so the head is already placed when the hands are solved
        visit(b.name)
    for pb in pbones:
        pb.rotation_mode = 'QUATERNION'

    hips_n = nm("Hips")
    spine_n = [nm(n) for n in SPINE_BONES if nm(n) in bones]
    toe_ok = {side: (nm(side + "ToeBase") in bones) for side in ("Left", "Right")}

    # character rest geometry (armature space)
    def rh(n): return rest_head[nm(n)]
    char_leg_len = ((rh("LeftUpLeg") - rh("LeftLeg")).length + (rh("LeftLeg") - rh("LeftFoot")).length +
                    (rh("RightUpLeg") - rh("RightLeg")).length + (rh("RightLeg") - rh("RightFoot")).length) / 2.0
    rest_hip_line = rh("LeftUpLeg") - rh("RightUpLeg")
    rest_sh_line = rh("LeftArm") - rh("RightArm")
    rest_up = (rh("LeftArm") + rh("RightArm")) / 2.0 - (rh("LeftUpLeg") + rh("RightUpLeg")) / 2.0
    F_hip_rest = _frame(rest_hip_line, rest_up)
    F_ch_rest = _frame(rest_sh_line, rest_up)
    ground_h = min(rh("LeftFoot").dot(up_arm), rh("RightFoot").dot(up_arm))
    # Body parts that can carry the weight on the floor, and how far their bone sits above the skin that touches it
    # (fractions of the character's height). Used so a head / hand / back on the floor stops the body from sinking
    # or floating, the same way the feet do when standing.
    char_h_ = max(1e-6, (rh("Head").dot(up_arm) - ground_h) * 1.12)
    floor_h = ground_h - 0.045 * char_h_                      # the floor, in the same height units as the bones
    CONTACT = [(nm(n_), m_ * char_h_) for n_, m_ in (("Head", 0.055), ("Neck", 0.04), ("Spine2", 0.045), ("Hips", 0.05),
               ("LeftHand", 0.012), ("RightHand", 0.012), ("LeftForeArm", 0.02), ("RightForeArm", 0.02),
               ("LeftArm", 0.035), ("RightArm", 0.035), ("LeftLeg", 0.03), ("RightLeg", 0.03),
               ("LeftToeBase", 0.02), ("RightToeBase", 0.02), ("LeftHandMiddle3", 0.008), ("RightHandMiddle3", 0.008), ("LeftHandIndex3", 0.008), ("RightHandIndex3", 0.008)) if nm(n_) in rest_head]

    # --- hands touching the face (e.g. a shocked face with both hands on the cheeks) ---
    # Pointing each arm bone the way MediaPipe's arm points is not enough: the character's arms and neck
    # have different proportions, so the hands end up near, but not ON, the face. When a wrist is close to the
    # head in the video we instead place the character's wrist at the same spot RELATIVE TO THE FACE and solve
    # the arm to reach it.
    head_n_ = nm("Head")
    top_n_ = nm("HeadTop_End")
    char_head_len = ((rest_head[top_n_] - rest_head[head_n_]).length if (top_n_ in bones and head_n_ in bones)
                     else 0.55 * rest_sh_line.length)
    fwd_rest = Wrot_inv @ V((0, -1, 0))                       # the character faces the camera
    fwd_rest = (fwd_rest - up_arm * fwd_rest.dot(up_arm)).normalized()
    arm_len = {}
    for sd in ("Left", "Right"):
        if all(nm(sd + x) in bones for x in ("Arm", "ForeArm", "Hand")):
            arm_len[sd] = ((rest_head[nm(sd + "ForeArm")] - rest_head[nm(sd + "Arm")]).length,
                           (rest_head[nm(sd + "Hand")] - rest_head[nm(sd + "ForeArm")]).length)
    can_contact = bool(arm_len) and head_n_ in bones and os.environ.get('CHARM_NO_CONTACT') != '1'
    side_rest_n = Wrot_inv @ V((1, 0, 0))
    side_rest_n = (side_rest_n - up_arm * side_rest_n.dot(up_arm)).normalized()
    body = measure_body(armature_obj, P, rest_head, up_arm, side_rest_n, fwd_rest) if (os.environ.get('CHARM_CLEARANCE') == '1' and os.environ.get('CHARM_NO_CLEARANCE') != '1') else None   # old oval push-out is OFF by default: it cost ~5 points of arm accuracy; the mesh-aware pass replaces it
    clear_log = [0]
    contact_log = [0]

    # human joints per frame, then smooth them.
    #   per_frame   : image-plane coordinates  -> used for the hips' movement through the frame
    #   dir_frames  : 3D world landmarks (metres, if the keypoints file has them) -> bone DIRECTIONS
    J = {"LS": 11, "RS": 12, "LE": 13, "RE": 14, "LW": 15, "RW": 16, "LH": 23, "RH": 24,
         "LK": 25, "RK": 26, "LA": 27, "RA": 28, "LT": 31, "RT": 32, "NO": 0, "LR": 7, "RR": 8}
    KNUCKLES = {"LF": (17, 19), "RF": (18, 20)}          # mean of pinky + index knuckle
    def build(lms, mk):
        d = {k: mk(lms[i]) for k, i in J.items()}
        for k, (a, b) in KNUCKLES.items():
            d[k] = (mk(lms[a]) + mk(lms[b])) / 2.0
        return d
    per_frame, dir_frames, vis_frames = [], [], []
    use_world = any(fe.get("world") for fe in frames)
    for fe in frames:
        lms = fe["landmarks"]
        if lms is None:
            continue
        f = fe["frame_index"] + 1
        per_frame.append((f, build(lms, lambda lm: human_point(lm, aspect))))
        vis_frames.append({k: float(lms[i].get("visibility", 1.0)) for k, i in J.items()})
        wl = fe.get("world")
        dir_frames.append((f, build(wl, human_point_world) if (use_world and wl) else per_frame[-1][1]))
    if not per_frame:
        return
    hand_series = None
    if os.environ.get('CHARM_NO_FINGERS') != '1':
        _hl = [fe.get("hands") for fe in frames if fe.get("landmarks") is not None]
        if any(h_ and (h_.get("left") or h_.get("right")) for h_ in _hl):
            hand_series = build_hand_series(_hl)
            print("Finger tracking: using detected hand landmarks "
                  f"(L {sum(1 for x in hand_series['Left'] if x)} / R {sum(1 for x in hand_series['Right'] if x)} frames)", flush=True)
    if os.environ.get('CHARM_NO_BRIDGE') != '1':
        valid = [fe for fe in frames if fe.get("landmarks") is not None]
        bad = find_bad_frames(valid, aspect)
        # everything between the first and last upside-down frame of a somersault is one unreadable stretch
        _inv = [(d['LH'].z + d['RH'].z) / 2 - (d['LS'].z + d['RS'].z) / 2 for _, d in per_frame]
        _n = len(bad); _i = 0
        while _i < _n:
            if _inv[_i] > 0.005:
                _j = _i
                _last = _i
                while _j < _n and _j - _last <= 10:
                    if _inv[_j] > 0.005:
                        _last = _j
                    _j += 1
                if _last - _i >= 5:                                  # a real stretch of being upside-down
                    for _m in range(max(0, _i - 6), min(_n, _last + 7)):
                        bad[_m] = True
                _i = _last + 1
            else:
                _i += 1
        # close short 'good' islands inside a tumble (a tangled pose can look fine for a few frames)
        _n = len(bad); _i = 0
        while _i < _n:
            if bad[_i]:
                _j = _i
                while _j < _n and bad[_j]:
                    _j += 1
                _k = _j
                while _k < _n and not bad[_k] and _k - _j < 14:
                    _k += 1
                if _k < _n and bad[_k] and _k - _j < 14 and (_j - _i) >= 6:
                    for _m in range(_j, _k):
                        bad[_m] = True
                    _i = _i                      # re-scan the merged run
                    continue
                _i = _j
            else:
                _i += 1
        if any(bad) and sum(bad) < 0.6 * len(bad):
            raw_c = [sum(d.values(), mathutils.Vector((0, 0, 0))) / len(d) for _, d in per_frame]
            inv_ = [(d['LH'].z + d['RH'].z) / 2 - (d['LS'].z + d['RS'].z) / 2 for _, d in per_frame]   # >0: shoulders below hips
            th_raw = unwrapped_torso_angles(per_frame)           # before bridging: still holds the real rotation
            nb = bridge_bad(per_frame, bad); bridge_bad(dir_frames, bad)
            if os.environ.get('CHARM_NO_FLIP') != '1':
                leg_ = sorted(sum((d[a_] - d[b_]).length for a_, b_ in (('LH', 'LK'), ('LK', 'LA'), ('RH', 'RK'), ('RK', 'RA'))) / 2.0 for _, d in per_frame)[int(0.5 * (len(per_frame) - 1))]
                nf = synthesize_flips([per_frame, dir_frames], th_raw, bad, raw_c, inv_, leg_)
                if nf:
                    print(f"Flip: {nf} somersault(s) detected - body rotation synthesised through the unreadable frames", flush=True)
            for i, b_ in enumerate(bad):                       # keep the neighbours' visibility too
                if b_:
                    k = i
                    while k > 0 and bad[k]:
                        k -= 1
                    vis_frames[i] = dict(vis_frames[k])
            print(f"Pose-failure bridge: {nb} of {len(bad)} frames (tumbling / unreadable) blended between good poses", flush=True)
    per_frame = smooth_positions(per_frame, window=SMOOTHING_WINDOW)
    dir_frames = smooth_positions(dir_frames, window=SMOOTHING_WINDOW)
    if FUSE_2D and use_world:
        dir_frames = fuse_image_and_world(per_frame, dir_frames)
    # visibility: MediaPipe still GUESSES joints that are outside the frame (e.g. hips and legs in a
    # close-up) with low visibility. Smooth it, then use it to fade those joints out (see "trust").
    half_v = 2
    vis_s = [{k: sum(vis_frames[j][k] for j in range(max(0, i - half_v), min(len(vis_frames), i + half_v + 1))) /
                 len(range(max(0, i - half_v), min(len(vis_frames), i + half_v + 1))) for k in vis_frames[i]}
             for i in range(len(vis_frames))]
    lower_vis = sum(min(v["LH"], v["RH"], v["LK"], v["RK"]) for v in vis_s) / len(vis_s)
    print(f"Mean lower-body visibility {lower_vis:.2f}" +
          ("  -> upper-body clip: legs/hips held in a neutral standing pose." if lower_vis < 0.5 else ""))
    print("Bone directions from:", "MediaPipe 3D WORLD landmarks" if use_world else "image-plane landmarks (re-run extraction for 3D world landmarks)")

    def leg2d(p):
        return sum((p[a] - p[b]).length for a, b in (("LH", "LK"), ("LK", "LA"), ("RH", "RK"), ("RK", "RA"))) / 2.0
    lens = sorted(leg2d(p) for _, p in per_frame)
    human_leg = lens[int(0.8 * (len(lens) - 1))] or 0.3
    s_scale = char_leg_len / human_leg
    hip_mid = lambda p: (p["LH"] + p["RH"]) / 2.0
    xs = sorted(hip_mid(p).x for _, p in per_frame)
    zs = sorted(hip_mid(p).z for _, p in per_frame)
    ref_x, ref_z = xs[len(xs) // 2], zs[len(zs) // 2]
    z_limit = 0.45 * char_leg_len
    print(f"FK retarget: aspect {aspect:.3f}, scale {s_scale:.3f}, bones driven: "
          f"{[b for b in LIMB_CHAINS if nm(b) in bones]}, spine: {len(spine_n)}")

    ident = Q((1, 0, 0, 0))
    prev_dir = {}

    def trust(v):                       # 0 when MediaPipe is guessing (<=0.35), 1 when it can see (>=0.7)
        return max(0.0, min(1.0, (v - 0.35) / 0.35))

    # --- grounding: is the whole body in the air (a jump), or is a foot on the floor? ---
    # Image-plane ankle heights, relative to a rolling "floor" (the lowest ankle position around that moment).
    # BODY_GROUND: the lowest of the ankles, wrists, nose and hips counts as "the part that should touch the floor".
    # With only the ankles, floor work (hands / head / back on the floor, legs in the air) was mistaken for a jump and
    # the character floated; set CHARM_FEET_GROUND=1 to get the old feet-only behaviour back.
    _low_keys = ("LA", "RA") if not BODY_GROUND else ("LA", "RA", "LW", "RW", "NO", "LH", "RH")
    az = [min(p[k].z for k in _low_keys) for _, p in per_frame]
    air_w = []
    for i in range(len(az)):
        lo_i, hi_i = max(0, i - 40), min(len(az), i + 41)
        floor_i = sorted(az[lo_i:hi_i])[max(0, int(0.08 * (hi_i - lo_i)) - 1)]
        h_air = (az[i] - floor_i) / max(human_leg, 1e-6)
        air_w.append(max(0.0, min(1.0, (h_air - 0.12) / 0.15)))      # 0 = a foot is down, 1 = clearly airborne
    for _k in _FLIP_FRAMES:                                   # somersault: certainly in the air
        if _k < len(air_w):
            air_w[_k] = 1.0
    airborne = sum(1 for a in air_w if a > 0.5)
    print(f"Grounding: {airborne} of {len(air_w)} frames look airborne (jumps); in all others a foot is kept on the floor.")

    # --- foot planting: when the person stays in one place, a planted foot must not slide ---
    hx = [hip_mid(p).x for _, p in per_frame]
    stationary = []
    for i in range(len(hx)):
        a_i, b_i = max(0, i - 6), min(len(hx) - 1, i + 6)
        spd = abs(hx[b_i] - hx[a_i]) / max((b_i - a_i) / float(fps_source), 1e-6) / max(human_leg, 1e-6)
        stationary.append(spd < 0.25)                                    # < 0.25 leg-lengths per second
    plant = {"foot": None, "xy": None}
    plant_frames = [0]

    # --- head pitch calibration (median forward tilt of the ear-shoulder line over the clip) ---
    head_pitch_bias = 0.0
    if os.environ.get('CHARM_NO_HEADCAL') != '1':
        tl = []
        for (_, pd_), vis_ in zip(dir_frames, vis_s):
            if min(vis_["LR"], vis_["RR"], vis_["LS"], vis_["RS"], vis_["LH"], vis_["RH"]) < 0.5:
                continue
            h_ = {k: Wrot_inv @ v for k, v in pd_.items()}
            sh_, hp_ = (h_["LS"] + h_["RS"]) / 2.0, (h_["LH"] + h_["RH"]) / 2.0
            up_ = sh_ - hp_; side_ = h_["LS"] - h_["RS"]; hu_ = (h_["LR"] + h_["RR"]) / 2.0 - sh_
            if min(up_.length, side_.length, hu_.length) < 1e-6:
                continue
            up_.normalize(); side_.normalize(); hu_.normalize()
            fwd_ = side_.cross(up_)
            tl.append(math.atan2(hu_.dot(fwd_), hu_.dot(up_)))
        if len(tl) >= 10:
            tl.sort(); med_ = tl[len(tl) // 2]
            head_pitch_bias = max(-0.6, min(0.6, med_))
            # the sign convention of rotating about the side axis is checked below on a sample frame
            print(f"Head calibration: typical ear-shoulder tilt {math.degrees(med_):.1f} deg removed", flush=True)

    # --- torso yaw stabiliser: median shoulder width over the clip, used to spot "edge-on" frames ---
    _sw = sorted((Wrot_inv @ (pd_["LS"] - pd_["RS"])).length for (_, pd_) in dir_frames)
    sh_width_ref = _sw[len(_sw) // 2] if _sw else 0.0
    yaw_step = math.radians(float(os.environ.get('CHARM_YAW_STEP', '10'))) * 30.0 / max(float(fps_source), 1.0)
    side_state = {"sh": None, "hp": None}

    for fi, ((blender_frame, p), (_, pd), vis) in enumerate(zip(per_frame, dir_frames, vis_s)):
        h = {k: Wrot_inv @ v for k, v in pd.items()}              # human joints in armature axes
        w_hips = trust(min(vis["LH"], vis["RH"]))
        w_sh = trust(min(vis["LS"], vis["RS"]))
        sh_mid, hp_mid = (h["LS"] + h["RS"]) / 2.0, (h["LH"] + h["RH"]) / 2.0
        # if the hips aren't visible we can't know the spine direction: assume upright
        up_t = (sh_mid - hp_mid).normalized() * w_hips + up_arm * (1.0 - w_hips)
        if os.environ.get('CHARM_NO_YAWSTAB') == '1':
            side_sh, side_hp = h["LS"] - h["RS"], h["LH"] - h["RH"]
        else:
            ut_ = up_t.normalized() if up_t.length > 1e-6 else up_arm
            sh_v, hp_v = h["LS"] - h["RS"], h["LH"] - h["RH"]
            sh_ok = sh_width_ref > 1e-6 and (sh_v - ut_ * sh_v.dot(ut_)).length > 0.45 * sh_width_ref
            hp_ok = sh_width_ref > 1e-6 and (hp_v - ut_ * hp_v.dot(ut_)).length > 0.30 * sh_width_ref
            # shoulders edge-on -> trust the hip line (and vice versa); if both are unreadable, hold the last yaw
            side_hp = _stab_side(side_state["hp"], hp_v, sh_v if sh_ok else None, ut_, hp_ok, yaw_step)
            side_sh = _stab_side(side_state["sh"], sh_v, hp_v if hp_ok else None, ut_, sh_ok, yaw_step)
            side_state["sh"], side_state["hp"] = side_sh, side_hp
        d_hips = ident.slerp((_frame(side_hp, up_t) @ F_hip_rest.inverted()).to_quaternion(), w_hips)
        d_chest = ident.slerp((_frame(side_sh, up_t) @ F_ch_rest.inverted()).to_quaternion(), w_sh)
        limb_w = {
            "LeftArm": ("LS", "LE"), "LeftForeArm": ("LE", "LW"), "LeftHand": ("LW", "LW"),
            "RightArm": ("RS", "RE"), "RightForeArm": ("RE", "RW"), "RightHand": ("RW", "RW"),
            "LeftUpLeg": ("LH", "LK"), "LeftLeg": ("LK", "LA"), "LeftFoot": ("LA", "LA"),
            "RightUpLeg": ("RH", "RK"), "RightLeg": ("RK", "RA"), "RightFoot": ("RA", "RA"),
        }
        ear_mid = (h["LR"] + h["RR"]) / 2.0
        head_up = ear_mid - sh_mid
        if head_pitch_bias and head_up.length > 1e-6:
            # the ears sit in front of the neck, and how far differs between pose models/clips, so a plain
            # "ears vs shoulders" estimate leaves the head tipped forward. Remove this clip's typical tilt.
            _s = (h["LS"] - h["RS"]); _u = (sh_mid - hp_mid)
            if _s.length > 1e-6 and _u.length > 1e-6:
                _s.normalize(); _u.normalize()
                head_up = mathutils.Quaternion(_s, -head_pitch_bias * w_sh) @ head_up
        d_head = (_frame(h["LR"] - h["RR"], head_up) @ F_ch_rest.inverted()).to_quaternion()
        d_head = d_chest.slerp(d_head, 0.85 * trust(min(vis["LR"], vis["RR"])))                       # heads are noisy: don't snap fully

        hm = hip_mid(p)
        zl = z_limit + air_w[fi] * 1.6 * char_leg_len            # a jump / somersault may rise well above the standing range
        dz = max(-z_limit, min(zl, (hm.z - ref_z) * s_scale)) * w_hips
        dx = (hm.x - ref_x) * s_scale * w_hips
        hips_shift = Wrot_inv @ V((dx, 0.0, dz))
        if os.environ.get('CHARM_DBGZ') and fi % 6 == 0 and 60 <= fi <= 150:
            print('DBGZ', fi, 'hm.z %.3f ref %.3f raw %.2f zl %.2f dz %.2f w %.2f air %.1f' % (hm.z, ref_z, (hm.z - ref_z) * s_scale, zl, dz, w_hips, air_w[fi]), flush=True)

        new_rot, new_head = {}, {}
        local_q, local_loc = {}, {}
        face_target = {}
        for n in order:
            par = parent_of[n]
            Rr = rest_rot[n]
            if par is None:
                R_inh = Rr
                head = rest_head[n].copy()
            else:
                carry = new_rot[par] @ rest_rot[par].inverted()    # what the parent has rotated by
                R_inh = carry @ Rr
                head = new_head[par] + carry @ (rest_head[n] - rest_head[par])
            R_new = R_inh
            short = n[len(P):] if n.startswith(P) else n

            if n == hips_n:
                R_new = d_hips.to_matrix() @ Rr
            elif n == nm("Head"):
                R_new = d_head.to_matrix() @ Rr
            elif n == nm("Neck"):
                R_new = d_chest.slerp(d_head, 0.5).to_matrix() @ Rr
            elif n in spine_n:
                w = (spine_n.index(n) + 1) / len(spine_n)
                R_new = d_hips.slerp(d_chest, w).to_matrix() @ Rr
            elif short in ("LeftShoulder", "RightShoulder") and os.environ.get('CHARM_NO_CLAVICLE') != '1' and nm(short[:-8] + "Arm") in bones:
                # the collar bone follows a raised arm a little, so the armpit skin is not stretched ("torn" look)
                k_ = short[0]
                d_arm = h[k_ + "E"] - h[k_ + "S"]
                if d_arm.length > 1e-6:
                    d_arm.normalize()
                    elev = max(0.0, min(1.0, (d_arm.dot(up_arm) + 0.15) / 0.85))          # 0: arm hangs, 1: arm straight up
                    elev = elev * elev * (3 - 2 * elev)
                    w_c = 0.38 * elev * trust(min(vis[k_ + "S"], vis[k_ + "E"]))
                    d_rest = (rest_head[nm(short[:-8] + "Arm")] - rest_head[n]).normalized()
                    d_cur = carry_dir(par, new_rot, rest_rot, d_rest)
                    d_goal = (d_rest * (1.0 - w_c) + d_arm * w_c).normalized()
                    R_new = d_cur.rotation_difference(d_goal).to_matrix() @ R_inh
            elif short in LIMB_CHAINS:
                ja, jb, child = LIMB_CHAINS[short]
                if nm(child) in bones and not (short.endswith("Foot") and not toe_ok["Left" if short[0] == "L" else "Right"]):
                    d_t = h[jb] - h[ja]
                    contact_c = 0.0
                    if can_contact and short in ("LeftArm", "RightArm", "LeftForeArm", "RightForeArm"):
                        sd = "Left" if short.startswith("Left") else "Right"
                        k_ = sd[0]
                        if sd in arm_len:
                            # use the IMAGE plane: where the hand is relative to the face on screen is reliable,
                            # while MediaPipe's 3D wrist is often ~15 cm too low when it overlaps the face
                            ear_w = max(math.hypot(p["LR"].x - p["RR"].x, p["LR"].z - p["RR"].z), 0.02)
                            off2 = (p[k_ + "W"].x - p["NO"].x, p[k_ + "W"].z - p["NO"].z)
                            ratio = math.hypot(*off2) / ear_w
                            contact_c = max(0.0, min(1.0, (1.9 - ratio) / 0.6))
                            contact_c *= trust(min(vis[k_ + "W"], vis[k_ + "E"]))
                    cc_hand = 0.0
                    if can_contact and short in ("LeftHand", "RightHand"):
                        sd = "Left" if short.startswith("Left") else "Right"
                        if sd in arm_len and (sd + "_fc") in face_target:
                            k_ = sd[0]
                            ear_w2 = max(math.hypot(p["LR"].x - p["RR"].x, p["LR"].z - p["RR"].z), 0.02)
                            r2 = math.hypot(p[k_ + "W"].x - p["NO"].x, p[k_ + "W"].z - p["NO"].z) / ear_w2
                            cc = max(0.0, min(1.0, (1.9 - r2) / 0.6)) * trust(min(vis[k_ + "W"], vis[k_ + "E"]))
                            cc_hand = cc
                            inward = face_target[sd + "_fc"] - head
                            inward = inward - up_arm * inward.dot(up_arm)
                            toward = up_arm + (inward.normalized() * 0.2 if inward.length > 1e-6 else up_arm * 0.0)   # fingers point UP along the cheek
                            if cc > 0.01 and toward.length > 1e-6:
                                d_t = d_t.normalized() * (1.0 - 0.8 * cc) + toward.normalized() * (0.8 * cc)
                    if contact_c > 0.01:
                        if short.endswith("ForeArm"):
                            T_ = face_target[sd]
                            d_ik = T_ - head
                        else:
                            hc = new_rot[head_n_] @ rest_rot[head_n_].inverted() if head_n_ in new_rot else None
                            if hc is None:
                                contact_c = 0.0
                            else:
                                char_head_w = 0.68 * char_head_len
                                # cheek-depth reference point (behind the nose), face centre height
                                fc = new_head[head_n_] + hc @ (up_arm * (0.45 * char_head_len) + fwd_rest * (0.25 * char_head_len))
                                sgn_ = 1.0 if sd == "Left" else -1.0
                                lat_ = off2[0] * sgn_ * (char_head_w / ear_w)               # metres; + = outward
                                lat_ = max(lat_, 0.6 * char_head_w)                         # palms sit on the cheeks, not in front of the nose
                                side_ = Wrot_inv @ V((1, 0, 0))
                                vert_ = Wrot_inv @ V((0, 0, off2[1] * (char_head_w / ear_w)))
                                T_ = fc + side_ * (sgn_ * lat_) + vert_ + fwd_rest * (0.15 * char_head_w)
                                face_target[sd] = T_
                                face_target[sd + "_fc"] = fc
                                S_ = head
                                L1, L2 = arm_len[sd]
                                v_ = T_ - S_
                                dd = max(min(v_.length, (L1 + L2) * 0.999), abs(L1 - L2) * 1.001 + 1e-4)
                                u_ = v_.normalized() if v_.length > 1e-6 else d_t.normalized()
                                a_ = (L1 * L1 - L2 * L2 + dd * dd) / (2.0 * dd)
                                hh = max(L1 * L1 - a_ * a_, 0.0) ** 0.5
                                pole = (h[k_ + "E"] - h[k_ + "S"])
                                pole = pole - u_ * pole.dot(u_)
                                pole = pole.normalized() if pole.length > 1e-6 else (-up_arm)
                                E_ = S_ + u_ * a_ + pole * hh
                                d_ik = E_ - S_
                        if contact_c > 0.01 and d_ik.length > 1e-6:
                            d_t = d_t.normalized() * (1.0 - contact_c) + d_ik.normalized() * contact_c
                            contact_log[0] += 1
                    if body is not None and short in ("LeftArm", "RightArm", "LeftForeArm", "RightForeArm") and (contact_c < 0.5 or short.endswith("Arm") and not short.endswith("ForeArm") or contact_c < 0.85) and d_t.length > 1e-6:
                        sp_ = new_rot[nm("Spine2")] @ rest_rot[nm("Spine2")].inverted() if nm("Spine2") in new_rot else None
                        if sp_ is not None and nm("Neck") in new_head:
                            L_seg = (rest_head[nm(child)] - rest_head[n]).length
                            d_new = push_out_of_torso(head, d_t.normalized(), L_seg, body, new_head[hips_n], new_head[nm("Neck")],
                                                      sp_ @ side_rest_n, sp_ @ fwd_rest)
                            if (d_new - d_t.normalized()).length > 1e-4:
                                clear_log[0] += 1
                            d_t = d_new
                    hs_ = None
                    if hand_series is not None and short in ("LeftHand", "RightHand"):
                        hs_ = hand_series["Left" if short[0] == "L" else "Right"][fi]
                        if hs_ and d_t.length > 1e-6:                     # the hand's own landmarks beat the 2 wrist-knuckle points
                            wh_ = 0.85 * hs_["w"] * (1.0 - cc_hand)
                            d_t = d_t.normalized() * (1.0 - wh_) + hs_["hdir"] * wh_
                    d_rest = (rest_head[nm(child)] - rest_head[n]).normalized()
                    d_cur = carry_dir(par, new_rot, rest_rot, d_rest)
                    if d_t.length > 1e-6:
                        d_t = d_t.normalized()
                        prev_dir[n] = d_t
                    else:
                        d_t = prev_dir.get(n, d_cur)
                    q = d_cur.rotation_difference(d_t)
                    if os.environ.get('CHARM_DBG') and short == 'RightForeArm' and blender_frame in (33, 49, 57):
                        print('DBG', blender_frame, 'target', [round(x, 3) for x in d_t], 'cur', [round(x, 3) for x in d_cur], 'h[RE]', [round(x, 3) for x in h['RE']], 'h[RW]', [round(x, 3) for x in h['RW']])
                    ja_, jb_ = limb_w[short]
                    w_b = trust(min(vis[ja_], vis[jb_]))
                    if short.endswith("Foot"):
                        w_b *= FOOT_WEIGHT
                    q = ident.slerp(q, w_b)
                    R_new = q.to_matrix() @ R_inh
                    if hs_ and short in ("LeftHand", "RightHand"):         # palm roll from the knuckle line
                        sdn = short[:-4]
                        ia_, pa_ = nm(sdn + "HandIndex1"), nm(sdn + "HandPinky1")
                        if ia_ in bones and pa_ in bones and d_t.length > 1e-6:
                            ax_ = d_t.normalized()
                            ac_ = (R_new @ rest_rot[n].inverted()) @ (rest_head[ia_] - rest_head[pa_])
                            at_ = hs_["across"]
                            ac_ = ac_ - ax_ * ac_.dot(ax_)
                            at_ = at_ - ax_ * at_.dot(ax_)
                            if ac_.length > 1e-6 and at_.length > 1e-6:
                                tw_ = ac_.normalized().rotation_difference(at_.normalized())
                                tw_ = ident.slerp(tw_, 0.8 * hs_["w"] * (1.0 - cc_hand))
                                R_new = tw_.to_matrix() @ R_new
            elif hand_series is not None and short in FINGER_BONE:
                sd_, key_, child_ = FINGER_BONE[short]
                hs_ = hand_series[sd_][fi]
                if hs_ and key_ in hs_ and nm(child_) in bones:
                    d_rest = (rest_head[nm(child_)] - rest_head[n]).normalized()
                    d_cur = carry_dir(par, new_rot, rest_rot, d_rest)
                    q = ident.slerp(d_cur.rotation_difference(hs_[key_]), hs_["w"])
                    R_new = q.to_matrix() @ R_inh
            new_rot[n] = R_new
            new_head[n] = head

        if os.environ.get('CHARM_DBG') and blender_frame in (33, 49, 57):
            fa, ha = nm('RightForeArm'), nm('RightHand')
            print('DBG2', blender_frame, 'fk forearm vec', [round(x, 3) for x in (new_head[ha] - new_head[fa]).normalized()], 'parent chain', [round(x,3) for x in (new_head[fa]-new_head[nm('RightArm')]).normalized()])
        # keep the feet on the floor: lift the character if a foot would sink below it
        shift = hips_shift.copy()
        low = min((new_head[nm("LeftFoot")] + shift).dot(up_arm), (new_head[nm("RightFoot")] + shift).dot(up_arm))
        # the head positions above were computed with no hip shift; add it back when testing
        gap = ground_h - low                                  # >0: foot sunk into the floor, <0: body floats above it
        if BODY_GROUND:                                       # ... and the same test for head, back, hands, knees: the most sunk part wins
            for n_c, m_c in CONTACT:
                gap = max(gap, floor_h + m_c - (new_head[n_c] + shift).dot(up_arm))
        if w_hips > 0.0:
            # on the ground: snap the lowest foot to the floor (no floating); in a jump: only stop sinking
            shift += up_arm * ((1.0 - air_w[fi]) * gap + air_w[fi] * max(0.0, gap))
        else:
            shift += up_arm * max(0.0, gap)

        if FOOT_PLANT and w_hips > 0.0 and stationary[fi] and air_w[fi] < 0.3:
            horiz = lambda v: v - up_arm * v.dot(up_arm)
            cands = []
            for fn in ("LeftFoot", "RightFoot"):
                h_f = (new_head[nm(fn)] + shift).dot(up_arm) - ground_h
                if h_f < 0.07 * char_leg_len:
                    cands.append((h_f, fn))
            if cands:
                fn = min(cands)[1]
                if plant["foot"] != fn:
                    plant["foot"], plant["xy"] = fn, horiz(new_head[nm(fn)] + shift)      # new foot down: lock it where it is
                else:
                    want = plant["xy"] - horiz(new_head[nm(fn)])                           # root position that keeps it there
                    corr = want - horiz(shift)
                    lim = 0.12 * char_leg_len
                    if corr.length > lim:
                        corr = corr.normalized() * lim
                    shift += corr * 0.85
                    plant_frames[0] += 1
            else:
                plant["foot"] = None
        else:
            plant["foot"] = None

        bpy.context.scene.frame_set(blender_frame)
        for n in order:
            pb = pbones[n]
            par = parent_of[n]
            Rr = rest_rot[n]
            if par is None:
                R_par_inh = Rr
            else:
                R_par_inh = new_rot[par] @ rest_rot[par].inverted() @ Rr
            Rb = R_par_inh.inverted() @ new_rot[n]
            pb.rotation_quaternion = Rb.to_quaternion()
            pb.keyframe_insert(data_path="rotation_quaternion", frame=blender_frame)
            if n == hips_n:
                pb.location = Rr.inverted() @ shift
                pb.keyframe_insert(data_path="location", frame=blender_frame)

        if os.environ.get('CHARM_DBG') and blender_frame in (33, 49, 57):
            bpy.context.view_layer.update()
            fa, ha = nm('RightForeArm'), nm('RightHand')
            v = (pbones[ha].head - pbones[fa].head).normalized()
            print('DBG3', blender_frame, 'scene pose forearm vec', [round(x, 3) for x in v])
        # camera follows the hips empty (see setup_camera_and_light)
        hips_world = W @ (new_head[hips_n] + shift)
        empties["TGT_hips_center"].location = hips_world
        empties["TGT_hips_center"].keyframe_insert(data_path="location", frame=blender_frame)

    print(f"Foot planting: {plant_frames[0]} frames held a planted foot in place (person standing/dancing in place).")
    if body is not None:
        print(f"Arm clearance: {clear_log[0]} arm-frames were turned away from the body.")
    if can_contact:
        print(f"Hands-on-face: arm solved to touch the face in {contact_log[0]} arm-frames "
              f"({'none - hands were never near the face' if not contact_log[0] else 'hands placed relative to the face'}).")
    bpy.context.scene.frame_end = per_frame[-1][0]
    bpy.context.scene.render.fps = int(fps_source)



FINGER_LMS = {"Thumb": (1, 2, 3, 4), "Index": (5, 6, 7, 8), "Middle": (9, 10, 11, 12),
              "Ring": (13, 14, 15, 16), "Pinky": (17, 18, 19, 20)}


def build_hand_series(hands_list, gap=12, win=2):
    """hands_list: per frame {"left": {...}|None, "right": ...}. Returns {"Left"|"Right": [None | dict]} where each
    dict maps 'Index1'.. -> unit direction vector, 'hdir' (wrist->middle knuckle), 'across' (index - pinky knuckle),
    plus 'w' (confidence 0..1). Short gaps are interpolated, the rest stay None (finger bones keep their pose)."""
    n = len(hands_list)
    out = {}
    for side in ("Left", "Right"):
        raw = []
        for hd in hands_list:
            e = (hd or {}).get(side.lower()) if hd else None
            if not e:
                raw.append(None)
                continue
            P = [human_point_world({"x": a, "y": b, "z": c}) for a, b, c in e["world"]]
            d = {}
            for fn, ids in FINGER_LMS.items():
                for k in range(3):
                    v = P[ids[k + 1]] - P[ids[k]]
                    if v.length > 1e-6:
                        d[f"{fn}{k + 1}"] = v.normalized()
            d["hdir"] = (P[9] - P[0]).normalized()
            d["across"] = (P[5] - P[17]).normalized()
            raw.append(d)
        keys = set(k for r in raw if r for k in r)
        filled, wts = [None] * n, [0.0] * n
        for i in range(n):
            if raw[i] is not None:
                filled[i], wts[i] = raw[i], 1.0
        i = 0
        while i < n:                                            # interpolate short gaps
            if raw[i] is None:
                j = i
                while j < n and raw[j] is None:
                    j += 1
                if i > 0 and j < n and (j - i) <= gap:
                    for m in range(i, j):
                        t = (m - i + 1) / (j - i + 1)
                        filled[m] = {k: (raw[i - 1][k].lerp(raw[j][k], t)).normalized() for k in keys
                                     if k in raw[i - 1] and k in raw[j]}
                        wts[m] = 0.7
                i = j
            else:
                i += 1
        sm = [None] * n
        for i in range(n):                                      # moving average of direction vectors
            if filled[i] is None:
                continue
            acc = {}
            for m in range(max(0, i - win), min(n, i + win + 1)):
                if filled[m] is None:
                    continue
                for k, v in filled[m].items():
                    acc[k] = acc.get(k, mathutils.Vector((0, 0, 0))) + v
            sm[i] = {k: (v.normalized() if v.length > 1e-6 else filled[i][k]) for k, v in acc.items()}
            sm[i]["w"] = wts[i]
        out[side] = sm
    return out


def carry_dir(par, new_rot, rest_rot, d_rest):
    """Where a bone's rest direction points once its parent's rotation is applied."""
    if par is None:
        return d_rest
    return ((new_rot[par] @ rest_rot[par].inverted()) @ d_rest).normalized()



# ---------------------------------------------------------------------------
# Facial expressions -> the character's shape keys (blendshapes)
# ---------------------------------------------------------------------------
# extract_pose.py stores 52 ARKit-style blendshape scores per frame under "face".
# If the character mesh has shape keys with matching names (jawOpen, mouthSmileLeft,
# eyeBlinkRight ...), we keyframe them.  Characters without facial shape keys simply
# get no facial animation (the script says so) - it never fails the render.

# ---------------------------------------------------------------------------
# Automatic face rig for characters WITHOUT facial shape keys
# ---------------------------------------------------------------------------
# Most Mixamo characters only have body bones, so there is nothing for the tracked
# expressions to drive. For those we build ARKit-named shape keys ourselves, as one smooth
# displacement field around the head (jaw drops, mouth corners lift, lids close, brows move).
# The SAME field is applied to every mesh (skin, eyes, teeth, lashes) so they stay consistent.
# It is approximate - tuned for typical human-proportioned heads, not hand-sculpted.

FACE_MIRROR = False      # set True if left/right expressions come out mirrored
FACE_CHIN_FRACTION = 0.15   # chin height below the Head bone, as a fraction of the head-top height


def _smooth(x, e0, e1):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def _gauss(d2, sigma):
    return np.exp(-d2 / (2.0 * sigma * sigma))


def face_displacements(a, s, f, Hf, a_chin):
    """a: height above the Head bone, s: sideways (+ = character's left), f: forward. All metres, arrays (N,).
    Returns {arkit_key_name: (N,3) displacement in (s, a, f) axes}. Pure numpy - no Blender needed."""
    n = len(a)
    z = np.zeros(n)
    fw = _smooth(f, 0.01, 0.05)                       # only the front of the head (not hair / back)
    a_mouth = a_chin + 0.21 * Hf
    a_eye = a_chin + 0.50 * Hf
    a_brow = a_chin + 0.60 * Hf
    out = {}

    def vec(ds, da, df):
        return np.stack([ds, da, df], axis=1)

    # --- jaw: everything below the mouth line (and in front of the neck) swings down
    below = _smooth(a_mouth + 0.02 * Hf - a, 0.0, 0.10 * Hf)
    jaw_front = _smooth(f, -0.02, 0.02)                # excludes the neck / back of head
    above_neck = _smooth(a, a_chin - 0.03, a_chin + 0.005)   # the neck (below the chin) stays put
    jw = below * jaw_front * above_neck
    out["jawOpen"] = vec(z, -0.15 * Hf * jw, -0.03 * Hf * jw)

    for side_name, sgn in (("Left", 1.0), ("Right", -1.0)):
        sc = sgn                                       # centre side of this feature
        d2m = (s - sc * 0.16 * Hf) ** 2 + (a - a_mouth) ** 2
        corner = _gauss(d2m, 0.07 * Hf) * fw
        out[f"mouthSmile{side_name}"] = vec(sgn * 0.045 * Hf * corner, 0.055 * Hf * corner, -0.01 * Hf * corner)
        out[f"mouthFrown{side_name}"] = vec(-sgn * 0.02 * Hf * corner, -0.05 * Hf * corner, 0.0 * corner)
        out[f"mouthPucker{side_name}"] = vec(-sgn * 0.07 * Hf * corner, z, 0.04 * Hf * corner)

        d2e = (s - sc * 0.14 * Hf) ** 2 + (a - a_eye) ** 2
        eye = _gauss(d2e, 0.055 * Hf) * fw
        out[f"eyeBlink{side_name}"] = vec(z, -(a - a_eye) * 0.95 * eye, z)            # lids squash to the centre line
        up_lid = eye * (a > a_eye)
        out[f"eyeWide{side_name}"] = vec(z, 0.04 * Hf * up_lid, 0.005 * Hf * up_lid)

        d2b = (s - sc * 0.15 * Hf) ** 2 + 2.0 * (a - a_brow) ** 2
        brow = _gauss(d2b, 0.075 * Hf) * fw
        out[f"browDown{side_name}"] = vec(-sgn * 0.01 * Hf * brow, -0.05 * Hf * brow, z)
        outer = brow * _smooth(np.abs(s) / Hf, 0.08, 0.2)
        out[f"browOuterUp{side_name}"] = vec(z, 0.06 * Hf * outer, z)

    d2i = (np.abs(s) - 0.06 * Hf) ** 2 + 2.0 * (a - a_brow) ** 2
    out["browInnerUp"] = vec(z, 0.06 * Hf * _gauss(d2i, 0.06 * Hf) * fw, z)
    return out


def build_auto_face_keys(armature_obj, bone_prefix):
    """Creates ARKit-named shape keys on the character's head. Returns how many keys were added."""
    head_bone = armature_obj.pose.bones.get(bone_prefix + "Head")
    if head_bone is None:
        print("Face: no 'Head' bone - cannot build an automatic face rig.")
        return 0
    W = armature_obj.matrix_world
    O = np.array(W @ armature_obj.data.bones[bone_prefix + "Head"].head_local)
    U = np.array([0.0, 0.0, 1.0])
    F = np.array([0.0, -1.0, 0.0])                    # characters face -Y (toward the camera)
    toe = armature_obj.data.bones.get(bone_prefix + "LeftToeBase")
    foot = armature_obj.data.bones.get(bone_prefix + "LeftFoot")
    if toe is not None and foot is not None:          # derive the facing direction from the feet
        d = np.array(W @ toe.head_local) - np.array(W @ foot.head_local)
        d[2] = 0.0
        if np.linalg.norm(d) > 1e-4:
            F = d / np.linalg.norm(d)
    X = np.cross(U, F)                                # the character's left

    meshes = []
    for obj in bpy.context.scene.objects:
        if obj.type != 'MESH':
            continue
        if not any(m.type == 'ARMATURE' and m.object == armature_obj for m in obj.modifiers):
            continue
        n = len(obj.data.vertices)
        co = np.empty(n * 3)
        obj.data.vertices.foreach_get("co", co)
        co = co.reshape(n, 3)
        M = np.array(obj.matrix_world)
        wco = co @ M[:3, :3].T + M[:3, 3]
        rel = wco - O
        meshes.append((obj, co, np.linalg.inv(M[:3, :3]), rel @ X, rel @ U, rel @ F))
    if not meshes:
        return 0

    top = max(float(m[4].max()) for m in meshes)        # highest point above the Head bone
    top = min(top, 0.45)                              # safety: a head is never taller than this
    a_chin = -FACE_CHIN_FRACTION * top
    Hf = top - a_chin
    print(f"Face: auto face rig - head height {Hf * 100:.1f} cm, facing {np.round(F, 2).tolist()}")

    made = 0
    for obj, co, Minv3, s, a, f in meshes:
        near = (a > a_chin - 0.35 * Hf) & (a < top + 0.05) & (np.abs(s) < 0.8 * Hf)
        if near.sum() < 20:
            continue
        sign = -1.0 if FACE_MIRROR else 1.0
        disp = face_displacements(a, s * sign, f, Hf, a_chin)
        if obj.data.shape_keys is None:
            obj.shape_key_add(name="Basis", from_mix=False)
        for name, d in disp.items():
            d = d * near[:, None]
            if float(np.abs(d).max()) < 1e-6:
                continue
            world_d = d[:, 0:1] * (X * sign) + d[:, 1:2] * U + d[:, 2:3] * F
            local_d = world_d @ Minv3.T
            kb = obj.shape_key_add(name=name, from_mix=False)
            kb.data.foreach_set("co", (co + local_d).ravel())
            made += 1
    print(f"Face: created {made} procedural face shape keys.")
    return made


def _norm_key(name):
    n = "".join(ch for ch in name.lower() if ch.isalnum())
    for junk in ("blendshapes", "blendshape", "arkit", "shapekey"):
        n = n.replace(junk, "")
    return n.replace("left", "l").replace("right", "r")


def _arkit_sources(key_name, arkit_names):
    """Work out which tracked ARKit expression(s) should drive a character shape key.
    1) exact ARKit name (case/underscore-insensitive), e.g. 'mouthSmile_L' <-> mouthSmileLeft
    2) keyword rules for other naming schemes, e.g. Mixamo's 'Smile_Left', 'Blink_Right', 'MouthOpen'.
    Returns a function f(arkit_dict) -> value, or None if the key isn't a facial expression."""
    n = _norm_key(key_name)
    for a in arkit_names:
        if _norm_key(a) == n:
            return lambda f, a=a: f.get(a, 0.0)

    side = None
    base = n
    if n.endswith("l") or n.endswith("r"):
        side, base = n[-1].upper(), n[:-1]

    def sd(arkit_base):                     # sided value (or the average if the key has no side)
        if side:
            return lambda f: f.get(arkit_base + ("Left" if side == "L" else "Right"), 0.0)
        return lambda f: (f.get(arkit_base + "Left", 0.0) + f.get(arkit_base + "Right", 0.0)) / 2.0

    def one(arkit): return lambda f: f.get(arkit, 0.0)

    rules = [
        (("blink",), sd("eyeBlink")),
        (("eyeswide", "eyewide", "eyeswiden", "eyeswidenl"), sd("eyeWide")),
        (("squint",), sd("eyeSquint")),
        (("browsdown", "browdown", "browslower", "browlower", "furrow", "anger", "angry"), sd("browDown")),
        (("browsouterup", "browouterup", "browsup", "browup", "browraise"),
         lambda f: max(sd("browOuterUp")(f), f.get("browInnerUp", 0.0))),
        (("browsin", "browin", "browsinner", "browinner"), one("browInnerUp")),
        (("smile", "happy"), sd("mouthSmile")),
        (("frown", "sad"), sd("mouthFrown")),
        (("mouthopen", "jawopen", "openmouth", "mouthopenwide"), one("jawOpen")),
        (("mouthwide", "mouthstretch", "stretch"), sd("mouthStretch")),
        (("mouthnarrow", "pucker", "whistle"), one("mouthPucker")),
        (("cheekpuff",), one("cheekPuff")),
        (("nosescrunch", "sneer"), sd("noseSneer")),
        (("jawleft", "jawl"), one("jawLeft")),
        (("jawright", "jawr"), one("jawRight")),
        (("jawfwd", "jawforward"), one("jawForward")),
        (("lowerlipdown",), sd("mouthLowerDown")),
        (("upperlipup",), sd("mouthUpperUp")),
        (("surprise", "surprised"), lambda f: 0.5 * f.get("jawOpen", 0.0) +
         0.5 * (f.get("eyeWideLeft", 0.0) + f.get("eyeWideRight", 0.0)) / 2.0),
    ]
    for keywords, fn in rules:
        if any(base == k or base.startswith(k) or base.endswith(k) for k in keywords):
            return fn
    return None


def animate_face(data, max_frames=None, armature_obj=None, bone_prefix=None):
    """Keyframes the character's facial shape keys from the tracked expressions.
    Prints lines starting with 'Face:' - app.py shows them in the Studio."""
    frames = data["frames"][:max_frames] if max_frames else data["frames"]
    if not any(fe.get("face") for fe in frames):
        print("Face: NO facial data - face_landmarker.task is missing or no face was found in the video "
              "(re-run the upload after adding face_landmarker.task).")
        return
    def collect():
        kbs = []
        for obj in bpy.context.scene.objects:
            if obj.type != 'MESH' or not obj.data.shape_keys:
                continue
            for kb in obj.data.shape_keys.key_blocks:
                if kb.name.lower() != "basis":
                    kbs.append(kb)
        return kbs

    arkit_names = sorted({k for fe in frames if fe.get("face") for k in fe["face"]})
    kblocks = collect()
    has_face_keys = any(_arkit_sources(kb.name, arkit_names) for kb in kblocks)
    if not has_face_keys:
        print("Face: this character has no facial shape keys - building an automatic face rig on its head mesh.")
        if armature_obj is not None and build_auto_face_keys(armature_obj, bone_prefix or ""):
            kblocks = collect()
        else:
            print("Face: could not build a face rig, so the face stays still.")
            return
    driven, unmatched = [], []
    for kb in kblocks:
        fn = _arkit_sources(kb.name, arkit_names)
        (driven if fn else unmatched).append((kb, fn) if fn else kb.name)
    print(f"Face: {len(driven)} of this character's {len(kblocks)} shape keys are driven by the tracked expressions.")
    if unmatched:
        print("Face: not driven (no matching expression):", sorted(unmatched)[:30])
    if not driven:
        return

    frame_nums, rows = [], []
    for fe in frames:
        if fe["landmarks"] is None:
            continue
        frame_nums.append(fe["frame_index"] + 1)
        rows.append(fe.get("face") or {})
    for kb, fn in driven:
        vals = [fn(r) if r else 0.0 for r in rows]
        sm = [sum(vals[max(0, i - 1): i + 2]) / len(vals[max(0, i - 1): i + 2]) for i in range(len(vals))]
        for fnum, v in zip(frame_nums, sm):
            kb.value = max(0.0, min(1.0, v))
            kb.keyframe_insert(data_path="value", frame=fnum)
    print(f"Face: keyframed {len(driven)} shape keys over {len(frame_nums)} frames.")


def setup_ik(armature_obj, empties, bone_prefix):
    pose_bones = armature_obj.pose.bones
    ik_setup = {
        bone_prefix + "LeftForeArm":  ("TGT_left_wrist", "TGT_left_elbow", 2, -1.5708),
        bone_prefix + "RightForeArm": ("TGT_right_wrist", "TGT_right_elbow", 2, -1.5708),
        bone_prefix + "LeftLeg":      ("TGT_left_ankle", "TGT_left_knee", 2, 1.5708),
        bone_prefix + "RightLeg":     ("TGT_right_ankle", "TGT_right_knee", 2, 1.5708),
    }
    for bone_name, (target_name, pole_name, chain_len, pole_angle) in ik_setup.items():
        if bone_name not in pose_bones:
            print(f"WARNING: bone '{bone_name}' not found - skipping")
            continue
        pbone = pose_bones[bone_name]
        ik = pbone.constraints.new("IK")
        ik.target = empties[target_name]
        ik.pole_target = empties[pole_name]
        ik.pole_angle = pole_angle
        ik.chain_count = chain_len
        ik.use_tail = True


def setup_root(armature_obj, empties, bone_prefix):
    pose_bones = armature_obj.pose.bones
    hips_bone_name = bone_prefix + "Hips"
    if hips_bone_name in pose_bones:
        hips = pose_bones[hips_bone_name]
        c = hips.constraints.new("COPY_LOCATION")
        c.target = empties["TGT_hips_center"]


def setup_camera_and_light(height, hips_empty):
    """Auto-framed camera and lighting.

    The camera is now PARENTED to the hips target empty, instead of sitting
    at a fixed world position. Previously, on a short test clip the camera
    looked fine because the character hadn't drifted far yet - but on a
    full-length video, the scripted forward-walk drift eventually carries
    the character right out of a static camera's view, leaving nothing but
    empty background for most of the clip. Parenting makes the camera
    follow automatically, at a constant relative distance, for the entire
    animation."""
    distance = max(height * 3.0, 4.0)
    cam_local_location = mathutils.Vector((0, -distance, height * 0.1))

    cam_data = bpy.data.cameras.new("AutoCam")
    cam_data.lens = 35  # wider than Blender's 50mm default, more margin around the character
    cam_obj = bpy.data.objects.new("AutoCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)

    cam_obj.parent = hips_empty
    cam_obj.location = cam_local_location  # relative to the hips empty from here on

    # aim from the camera's local offset back toward the parent's origin
    direction = (mathutils.Vector((0, 0, 0)) - cam_local_location).normalized()
    cam_obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.camera = cam_obj

    light_data = bpy.data.lights.new("AutoSun", type='SUN')
    light_data.energy = 3.0
    light_obj = bpy.data.objects.new("AutoSun", light_data)
    light_obj.rotation_euler = (0.9, 0, 0.6)
    bpy.context.collection.objects.link(light_obj)

    fill_data = bpy.data.lights.new("AutoFill", type='SUN')
    fill_data.energy = 1.2
    fill_obj = bpy.data.objects.new("AutoFill", fill_data)
    fill_obj.rotation_euler = (0.9, 0, -2.4)
    bpy.context.collection.objects.link(fill_obj)

    # A visible ground plane, so the character doesn't look like it's
    # floating in a void - purely visual, has no effect on the animation.
    bpy.ops.mesh.primitive_plane_add(size=max(height * 60, 100), location=(0, 0, 0))
    bpy.context.active_object.name = "CHARM_GroundPlane"


def render_video(output_path):
    """Renders a PNG frame sequence instead of a direct video file. Some
    Blender builds (including the one this failed on) don't have FFmpeg
    compiled in, so 'FFMPEG' isn't a valid render format - only image
    formats are. PNG is always supported, so we render frames here and let
    app.py stitch them into an actual MP4 afterward using OpenCV.

    Uses the Workbench engine instead of EEVEE - EEVEE needs a GPU shading
    context that isn't always reliably available when Blender runs
    invisibly in the background, which is the likely cause of a render
    hanging indefinitely instead of failing with a clear error. Workbench
    is simple, fast, and CPU-safe - lower visual quality, but it actually
    finishes."""
    scene = bpy.context.scene
    frames_dir = output_path + "_frames"
    os.makedirs(frames_dir, exist_ok=True)

    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = os.path.join(frames_dir, "frame_")
    scene.frame_start = 1
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.render.resolution_x = 640
    scene.render.resolution_y = 480

    # Workbench doesn't reliably show a character's actual texture/color by
    # default - some FBX materials display fine, others come out flat gray
    # depending on how their material was authored. Forcing 'TEXTURE' mode
    # makes it actually use the imported image textures instead of guessing.
    scene.display.shading.color_type = 'TEXTURE'
    scene.display.shading.light = 'STUDIO'
    scene.render.resolution_percentage = 100
    # FXAA is ~4-5x faster than Blender's default Workbench AA (8 samples) with almost the same look
    try:
        scene.display.render_aa = os.environ.get('CHARM_AA', 'FXAA')
    except Exception as _e:
        print('render_aa not set:', _e)
    scene.render.image_settings.compression = 15

    print(f"Rendering frames {scene.frame_start}-{scene.frame_end} as PNG sequence to {frames_dir} ...")
    bpy.ops.render.render(animation=True)
    print("Frame rendering complete.")


    meta = {"frames_dir": frames_dir, "fps": scene.render.fps}
    with open(output_path + ".meta.json", "w") as f:
        json.dump(meta, f)


def bake_animation_for_export(armature_obj, frame_start, frame_end):
    """Converts the IK-solved motion into literal keyframes on every bone.

    This matters because our animation is driven by IK CONSTRAINTS, not
    plain keyframes - the actual bone rotations only exist as a live solve
    result each frame, evaluated by Blender's IK solver. The glTF/GLB format
    has no concept of Blender's IK constraints, only literal keyframe data -
    so without this step, exporting would produce a GLB frozen in the bind
    pose with no motion in it at all."""
    print("Baking IK-solved motion into keyframes for export...")
    bpy.context.view_layer.objects.active = armature_obj
    bpy.ops.object.mode_set(mode='POSE')
    bpy.ops.pose.select_all(action='SELECT')
    bpy.ops.nla.bake(
        frame_start=frame_start,
        frame_end=frame_end,
        only_selected=True,
        visual_keying=True,
        clear_constraints=False,
        clear_parents=False,
        use_current_action=False,
        bake_types={'POSE'},
    )
    bpy.ops.object.mode_set(mode='OBJECT')
    print("Baking complete.")


def export_glb(glb_path):
    """Exports the animated character as a .glb - a single self-contained
    3D file (mesh + skeleton + baked animation) that can be loaded directly
    in a browser with an interactive, rotatable 3D viewer.

    The ground plane is deliberately EXCLUDED from this export. It's 100+
    metres wide (needed so the character doesn't walk off the edge during
    the video render), but a browser 3D viewer auto-fits its camera to show
    the whole scene - so including the plane made the character render as a
    tiny unzoomable speck in the middle of a giant white surface."""
    print(f"Exporting animated GLB to {glb_path} ...")

    ground = bpy.data.objects.get("CHARM_GroundPlane")
    if ground:
        ground.hide_set(True)
        ground.hide_render = True

    # select everything EXCEPT the ground plane, then export selection only
    bpy.ops.object.select_all(action='DESELECT')
    for obj in bpy.context.scene.objects:
        if obj.name != "CHARM_GroundPlane" and obj.type in {'MESH', 'ARMATURE'}:
            obj.select_set(True)

    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format='GLB',
        use_selection=True,
        export_animations=True,
        export_frame_range=True,
        export_force_sampling=True,
        export_apply=False,          # True would DROP the facial shape keys from the GLB
        export_morph=True,
    )
    print("GLB export complete.")


# ---------------------------------------------------------------------------------------------------------------
# Mesh-aware arm collision pass (v3).
# animate_fk() keys the arms from the *direction* of the human's limbs. The character's body is thicker than the human
# skeleton, so a hand on the hip or an arm across the belly ends up INSIDE the character. This pass rebuilds the
# character's torso surface from its real mesh on every frame and nudges the shoulder / elbow, by the smallest amount,
# until the forearm and hand rest ON the body surface instead of in it. Everything else about the motion is untouched.
# Disable with CHARM_NO_MESHCOLLIDE=1.
# ---------------------------------------------------------------------------------------------------------------
def _signed_dist(p, loc, nrm, dist):
    """Distance from p to the torso surface, negative when p is really BEHIND the skin. The torso surface is open
    (neck, shoulders, thighs), so a point beside an open edge must not count as inside: it has to sit behind the face."""
    if dist < 1e-9:
        return 0.0
    s = (p - loc).dot(nrm)
    return -dist if (s / dist < -0.35 and dist < 0.09) else dist


def _torso_surface_builder(armature_obj, bone_prefix):
    pb = armature_obj.pose.bones
    names = [bone_prefix + n for n in ("Hips", "Spine", "Spine1", "Spine2", "LeftUpLeg", "RightUpLeg") if (bone_prefix + n) in pb]
    bidx = {n: i for i, n in enumerate(names)}
    meshes = [o for o in bpy.data.objects if o.type == 'MESH' and any(m.type == 'ARMATURE' and m.object == armature_obj for m in o.modifiers)]
    best = None
    Minv = armature_obj.matrix_world.inverted()
    for o in meshes:
        gname = {g.index: g.name for g in o.vertex_groups}
        nv = len(o.data.vertices)
        dom_t = np.zeros(nv, dtype=bool)
        W = np.zeros((nv, len(names)))
        for v in o.data.vertices:
            tot = 0.0
            for g in v.groups:
                nm = gname.get(g.group, "")
                tot += g.weight
                if nm in bidx:
                    W[v.index, bidx[nm]] = g.weight
            if tot > 0:
                dom_t[v.index] = W[v.index].sum() > 0.5 * tot
        pm = np.array([dom_t[list(pl.vertices)].all() for pl in o.data.polygons], dtype=bool)
        if pm.sum() == 0:
            continue
        if best is None or pm.sum() > best[0]:
            best = (pm.sum(), o, pm, W, dom_t)
    if best is None:
        return None
    _, o, pm, W, dom_t = best
    me = o.data
    me.calc_loop_triangles()
    nt = len(me.loop_triangles)
    tri = np.empty(nt * 3, dtype=np.int64); me.loop_triangles.foreach_get('vertices', tri)
    pi = np.empty(nt, dtype=np.int64); me.loop_triangles.foreach_get('polygon_index', pi)
    tris = tri.reshape(-1, 3)[pm[pi]]
    used = np.unique(tris)
    remap = -np.ones(len(me.vertices), dtype=np.int64); remap[used] = np.arange(len(used))
    tris = remap[tris]
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    mw = Minv @ o.matrix_world
    mwn = np.array(mw)
    rest = co[used] @ mwn[:3, :3].T + mwn[:3, 3]           # rest positions in armature space
    Wu = W[used]; ws = Wu.sum(axis=1, keepdims=True); ws[ws == 0] = 1.0
    Wu = Wu / ws
    rest_inv = [np.array(pb[n].bone.matrix_local.inverted()) for n in names]
    tri_list = [tuple(t) for t in tris.tolist()]

    def build():
        P = np.zeros_like(rest)
        for i, n in enumerate(names):
            S = np.array(pb[n].matrix) @ rest_inv[i]
            P += Wu[:, i:i + 1] * (rest @ S[:3, :3].T + S[:3, 3])
        mwa = np.array(armature_obj.matrix_world)
        Pw = P @ mwa[:3, :3].T + mwa[:3, 3]
        return BVHTree.FromPolygons(Pw.tolist(), tri_list, all_triangles=True)
    return build


def resolve_arm_collisions(armature_obj, bone_prefix, passes=3):
    if os.environ.get('CHARM_NO_MESHCOLLIDE') == '1':
        return
    from mathutils.bvhtree import BVHTree
    globals()['BVHTree'] = BVHTree
    pb = armature_obj.pose.bones
    sides = [sd for sd in ("Left", "Right") if all((bone_prefix + sd + n) in pb for n in ("Arm", "ForeArm", "Hand"))]
    if not sides:
        return
    build = _torso_surface_builder(armature_obj, bone_prefix)
    if build is None:
        print("Mesh collision pass: no torso mesh found, skipped.")
        return
    Marm = armature_obj.matrix_world
    head_b = pb.get(bone_prefix + "Head")
    feet = [Marm @ pb[bone_prefix + n].head for n in ("LeftFoot", "RightFoot") if (bone_prefix + n) in pb]
    height = ((Marm @ head_b.head).z - min(f.z for f in feet)) * 1.08 if (head_b is not None and feet) else 1.7
    c_fore = float(os.environ.get('CHARM_CLEAR_FORE', '0.017')) * height   # centre line of the forearm stays this far from the skin
    c_hand = float(os.environ.get('CHARM_CLEAR_HAND', '0.012')) * height
    c_upper = float(os.environ.get('CHARM_CLEAR_UPPER', '0.010')) * height
    lam = 1e-4

    def rotate_about(bone, joint, rotvec):
        ang = rotvec.length
        if ang < 1e-7:
            return
        R = mathutils.Matrix.Rotation(ang, 4, rotvec.normalized())
        T1 = mathutils.Matrix.Translation(joint); T0 = mathutils.Matrix.Translation(-joint)
        bone.matrix = Marm.inverted() @ (T1 @ R @ T0 @ (Marm @ bone.matrix))

    scene = bpy.context.scene
    n_fixed = 0
    keyed = []
    for fr in range(scene.frame_start, scene.frame_end + 1):
        scene.frame_set(fr)
        bvh = build()
        changed = False
        for it in range(passes):
            any_viol = False
            for sd in sides:
                a, f, h = pb[bone_prefix + sd + "Arm"], pb[bone_prefix + sd + "ForeArm"], pb[bone_prefix + sd + "Hand"]
                sh, el, wr, tip = Marm @ a.head, Marm @ f.head, Marm @ h.head, Marm @ h.tail
                samples = []     # (point, on_forearm?, clearance)
                for t in (0.6, 0.85):
                    samples.append((sh.lerp(el, t), False, c_upper))
                for t in (0.2, 0.45, 0.7, 0.9):
                    samples.append((el.lerp(wr, t), True, c_fore))
                samples.append((wr, True, c_hand)); samples.append((wr.lerp(tip, 0.5), True, c_hand)); samples.append((tip, True, c_hand))
                rows, rhs = [], []
                for (p, on_f, c) in samples:
                    loc, nrm, idx, dist = bvh.find_nearest(p)
                    if loc is None:
                        continue
                    sdist = _signed_dist(p, loc, nrm, dist)
                    if sdist >= c:
                        continue
                    need = c - sdist
                    # d p = theta_a x (p - sh) [+ theta_f x (p - el)]  ->  n . dp = need
                    ra = p - sh
                    ja = ra.cross(nrm)                       # n . (theta x r) = theta . (r x n)
                    row = list(ja)
                    if on_f:
                        rf = p - el
                        row += list(rf.cross(nrm))
                    else:
                        row += [0.0, 0.0, 0.0]
                    rows.append(row); rhs.append(need)
                if not rows:
                    continue
                any_viol = True
                A = np.array(rows); b = np.array(rhs)
                Wd = np.diag([1 / 3.0] * 3 + [1.0] * 3)            # prefer bending the elbow over moving the shoulder
                M = A @ Wd @ A.T + lam * np.eye(len(b))
                theta = Wd @ A.T @ np.linalg.solve(M, b)
                tha = mathutils.Vector(theta[:3]); thf = mathutils.Vector(theta[3:])
                if tha.length > 0.5: tha *= 0.5 / tha.length
                if thf.length > 0.9: thf *= 0.9 / thf.length
                rotate_about(a, sh, tha)
                bpy.context.view_layer.update()
                el2 = Marm @ f.head
                rotate_about(f, el2, thf)
                bpy.context.view_layer.update()
                changed = True
            if not any_viol:
                break
        if os.environ.get('CHARM_DEBUG_COLLIDE') == '1':
            bvh = build()
            for sd in sides:
                a, f, h = pb[bone_prefix + sd + "Arm"], pb[bone_prefix + sd + "ForeArm"], pb[bone_prefix + sd + "Hand"]
                sh, el, wr, tip = Marm @ a.head, Marm @ f.head, Marm @ h.head, Marm @ h.tail
                worst = 9.0
                for p_, c_ in [(el.lerp(wr, 0.45), c_fore), (el.lerp(wr, 0.75), c_fore), (wr, c_hand), (wr.lerp(tip, 0.6), c_hand)]:
                    loc, nrm, idx, dist = bvh.find_nearest(p_)
                    sdv = _signed_dist(p_, loc, nrm, dist)
                    worst = min(worst, sdv - c_)
                if worst < -0.005:
                    print(f"DBG f{fr} {sd}: residual violation {worst*100:.1f} cm (changed={changed})")
        if changed:
            n_fixed += 1
            for sd in sides:
                for n in ("Arm", "ForeArm", "Hand"):
                    pb[bone_prefix + sd + n].keyframe_insert('rotation_quaternion', frame=fr)
    print(f"Mesh collision pass: arms corrected on {n_fixed} of {scene.frame_end - scene.frame_start + 1} frames.")


def main():
    args = parse_args()

    with open(args.json, "r") as f:
        data = json.load(f)

    print("Clearing scene...")
    clear_scene()

    print(f"Importing character: {args.character}")
    armature_obj = import_character(args.character)

    print("Resetting to bind pose...")
    reset_to_bind_pose(armature_obj)

    bone_prefix = args.bone_prefix or detect_bone_prefix(armature_obj)

    xy_scale = measure_character_height(armature_obj, bone_prefix)
    z_scale = xy_scale * Z_SCALE_FACTOR

    print("Creating target empties...")
    empties = create_empties()

    print("Animating from keypoint data...")
    use_fk = can_use_directional(armature_obj, bone_prefix)
    if use_fk:
        animate_fk(data, empties, armature_obj, bone_prefix, args.max_frames)
        resolve_arm_collisions(armature_obj, bone_prefix)
    else:
        animate_empties(data, empties, armature_obj, xy_scale, z_scale, bone_prefix, args.max_frames)
        print("Setting up IK...")
        setup_ik(armature_obj, empties, bone_prefix)
        setup_root(armature_obj, empties, bone_prefix)

    animate_face(data, args.max_frames, armature_obj, bone_prefix)

    print("Setting up camera and lighting...")
    setup_camera_and_light(xy_scale * 0.55, empties["TGT_hips_center"])

    os.makedirs(os.path.dirname(args.output) or ".", exist_ok=True)
    render_video(args.output)

    if args.glb_output:
        bake_animation_for_export(armature_obj, bpy.context.scene.frame_start, bpy.context.scene.frame_end)
        os.makedirs(os.path.dirname(args.glb_output) or ".", exist_ok=True)
        export_glb(args.glb_output)

    print(f"DONE. Output written to: {args.output}")


main()