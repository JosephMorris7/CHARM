"""
retarget_ik.py
--------------
Stage 3 of the pipeline: Motion Retargeting (IK-based).

Run this INSIDE Blender's Scripting tab (not from a normal terminal - it needs
the `bpy` module, which only exists inside Blender's own Python).

v2 changes:
  - Hip motion is now RELATIVE to frame 1 (a delta), not an absolute world
    teleport - this fixes characters flying off / twisting into odd shapes
  - XY_SCALE is now AUTO-CALCULATED from the character's actual measured
    height in Blender, instead of a guessed constant
"""

import bpy
import json
import mathutils

# ----------------------------------------------------------------------
# CONFIG - edit these two lines for your setup
# ----------------------------------------------------------------------
JSON_PATH = "C:/Users/ACER/OneDrive/Desktop/morphx-ai/outputs/dance_keypoints.json"
ARMATURE_NAME = "Armature"

# Some Mixamo characters export with "mixamorig:" as the bone prefix, others
# with "mixamorig1:" (or higher numbers). Check your character's actual bone
# names (search box in the Outliner, or Pose Mode) and set this to match.
BONE_PREFIX = "mixamorig:"

# Bones used to measure the character's real height, to auto-scale motion.
# These should exist on any Mixamo rig.
HEAD_BONE = BONE_PREFIX + "Head"
FOOT_BONE = BONE_PREFIX + "LeftFoot"

Z_SCALE_FACTOR = 0.5  # depth (mediapipe z) scale, relative to XY_SCALE

# Approximate forward walking speed (meters/second) - NOT derived from the
# video (a single camera can't measure real-world distance travelled), just
# a reasonable manually-set value so the character visibly moves forward.
# Set to 0.0 to disable forward movement entirely.
FORWARD_SPEED = 0.6

# Direction the character walks in world space. Try (0,-1,0) first; if it
# walks backward or sideways, try (0,1,0), (1,0,0), or (-1,0,0) instead.
FORWARD_DIRECTION = mathutils.Vector((0, -1, 0))

# Number of frames averaged together to smooth out pose-detection jitter.
# Higher = smoother but less responsive to fast movement. 5-9 is a good start.
SMOOTHING_WINDOW = 7

# Mediapipe landmark indices (from extract_pose.py's LANDMARK_NAMES list)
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

IK_SETUP = {
    # bone_name: (ik_target_empty, pole_target_empty, chain_length, pole_angle)
    BONE_PREFIX + "LeftForeArm":  ("TGT_left_wrist", "TGT_left_elbow", 2, -1.5708),
    BONE_PREFIX + "RightForeArm": ("TGT_right_wrist", "TGT_right_elbow", 2, -1.5708),
    BONE_PREFIX + "LeftLeg":      ("TGT_left_ankle", "TGT_left_knee", 2, 1.5708),
    BONE_PREFIX + "RightLeg":     ("TGT_right_ankle", "TGT_right_knee", 2, 1.5708),
}


def measure_character_height(armature_obj):
    """Measure real-world height (in meters) from Hips to Head, using the
    armature's actual pose bone world positions - this accounts for any
    object-level scale/rotation automatically."""
    pbones = armature_obj.pose.bones
    head = pbones.get(HEAD_BONE)
    foot = pbones.get(FOOT_BONE)
    if head is None or foot is None:
        print(f"WARNING: could not find {HEAD_BONE} or {FOOT_BONE} for auto-scale; "
              f"falling back to XY_SCALE = 2.0")
        return 2.0

    head_world = armature_obj.matrix_world @ head.head
    foot_world = armature_obj.matrix_world @ foot.head
    height = (head_world - foot_world).length
    print(f"Measured character height (hips-to-head to foot span): {height:.3f} m")
    # mediapipe's normalized vertical span for a standing figure is roughly
    # 0.5-0.6 of the frame height; we scale so that maps to the character's
    # real height.
    scale = height / 0.55
    print(f"Auto-computed XY_SCALE = {scale:.3f}")
    return scale


def landmark_to_local_offset(lm, xy_scale, z_scale):
    """Convert one mediapipe landmark into an XZY offset vector (NOT yet
    positioned in world space - this is a raw coordinate conversion)."""
    x = (lm["x"] - 0.5) * xy_scale
    y = lm["z"] * z_scale
    z = (1.0 - lm["y"]) * xy_scale
    return mathutils.Vector((x, y, z))


def midpoint_offset(landmarks, name_a, name_b, xy_scale, z_scale):
    a = landmarks[LM[name_a]]
    b = landmarks[LM[name_b]]
    va = landmark_to_local_offset(a, xy_scale, z_scale)
    vb = landmark_to_local_offset(b, xy_scale, z_scale)
    return (va + vb) / 2.0


def get_target_offset(landmarks, empty_name, xy_scale, z_scale):
    names = EMPTY_TARGETS[empty_name]
    if len(names) == 2:
        return midpoint_offset(landmarks, names[0], names[1], xy_scale, z_scale)
    else:
        lm = landmarks[LM[names[0]]]
        return landmark_to_local_offset(lm, xy_scale, z_scale)


def create_empties():
    created = {}
    for empty_name in EMPTY_TARGETS:
        if empty_name in bpy.data.objects:
            obj = bpy.data.objects[empty_name]
        else:
            obj = bpy.data.objects.new(empty_name, None)
            obj.empty_display_size = 0.08
            obj.empty_display_type = "SPHERE"
            bpy.context.collection.objects.link(obj)
        # clear any existing animation from previous runs
        obj.animation_data_clear()
        created[empty_name] = obj
    return created


def get_rest_world_position(armature_obj, empty_name):
    """Where should this target START, in world space, so the character's
    own rest pose is the baseline (frame-1 offsets get added on top of this)."""
    pbones = armature_obj.pose.bones
    mapping = {
        "TGT_hips_center": BONE_PREFIX + "Hips",
        "TGT_chest_center": BONE_PREFIX + "Spine1",
        "TGT_left_elbow": BONE_PREFIX + "LeftForeArm",
        "TGT_right_elbow": BONE_PREFIX + "RightForeArm",
        "TGT_left_wrist": BONE_PREFIX + "LeftHand",
        "TGT_right_wrist": BONE_PREFIX + "RightHand",
        "TGT_left_knee": BONE_PREFIX + "LeftLeg",
        "TGT_right_knee": BONE_PREFIX + "RightLeg",
        "TGT_left_ankle": BONE_PREFIX + "LeftFoot",
        "TGT_right_ankle": BONE_PREFIX + "RightFoot",
    }
    bone_name = mapping.get(empty_name)
    if bone_name and bone_name in pbones:
        return armature_obj.matrix_world @ pbones[bone_name].head
    return mathutils.Vector((0, 0, 0))


def smooth_positions(raw_positions_per_frame, window=7):
    """Moving-average smoothing across frames, per target, to remove
    frame-to-frame jitter caused by pose-detection noise in the source video."""
    if not raw_positions_per_frame:
        return raw_positions_per_frame

    names = list(raw_positions_per_frame[0][1].keys())
    frame_numbers = [bf for bf, _ in raw_positions_per_frame]
    n = len(raw_positions_per_frame)
    half = window // 2

    smoothed = []
    for i in range(n):
        lo = max(0, i - half)
        hi = min(n, i + half + 1)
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


def animate_empties(data, empties, armature_obj, xy_scale, z_scale):
    fps_source = data.get("fps", 30)
    frames = data["frames"]

    rest_positions = {name: get_rest_world_position(armature_obj, name) for name in empties}
    frame1_offsets = None
    first_valid_frame_index = None

    # Pass 1: compute raw (pre-floor-lock) positions for every frame, so we
    # can find the lowest foot height and correct all frames consistently.
    raw_positions_per_frame = []  # list of (blender_frame, {name: Vector})

    for frame_entry in frames:
        landmarks = frame_entry["landmarks"]
        if landmarks is None:
            continue

        blender_frame = frame_entry["frame_index"] + 1
        if first_valid_frame_index is None:
            first_valid_frame_index = frame_entry["frame_index"]

        offsets = {
            name: get_target_offset(landmarks, name, xy_scale, z_scale)
            for name in empties
        }
        if frame1_offsets is None:
            frame1_offsets = offsets  # baseline: first valid frame's pose = the rest pose

        # time elapsed since the first valid frame, for forward walking drift
        seconds_elapsed = (frame_entry["frame_index"] - first_valid_frame_index) / fps_source
        forward_offset = FORWARD_DIRECTION.normalized() * (FORWARD_SPEED * seconds_elapsed)

        positions = {}
        for name in empties:
            delta = offsets[name] - frame1_offsets[name]
            positions[name] = rest_positions[name] + delta + forward_offset

        raw_positions_per_frame.append((blender_frame, positions))

    # Smooth the raw per-frame positions to remove frame-to-frame jitter from
    # pose-detection noise, before baking them into keyframes.
    raw_positions_per_frame = smooth_positions(raw_positions_per_frame, window=SMOOTHING_WINDOW)

    # Pass 2: floor-lock. Find how far below (or above) the ground the lowest
    # foot target is on each frame, and shift the ENTIRE body up/down so the
    # lowest foot always touches z=0 (assumes the scene floor is at z=0).
    foot_names = ["TGT_left_ankle", "TGT_right_ankle"]
    for blender_frame, positions in raw_positions_per_frame:
        lowest_foot_z = min(positions[name].z for name in foot_names)
        floor_correction = -lowest_foot_z

        bpy.context.scene.frame_set(blender_frame)
        for name, obj in empties.items():
            corrected = positions[name] + mathutils.Vector((0, 0, floor_correction))
            obj.location = corrected
            obj.keyframe_insert(data_path="location", frame=blender_frame)

    bpy.context.scene.frame_end = frames[-1]["frame_index"] + 1
    bpy.context.scene.render.fps = int(fps_source)


def setup_ik(armature_obj, empties):
    pose_bones = armature_obj.pose.bones
    for bone_name, (target_name, pole_name, chain_len, pole_angle) in IK_SETUP.items():
        if bone_name not in pose_bones:
            print(f"WARNING: bone '{bone_name}' not found - skipping")
            continue
        pbone = pose_bones[bone_name]
        for c in list(pbone.constraints):
            if c.type == "IK":
                pbone.constraints.remove(c)
        ik = pbone.constraints.new("IK")
        ik.target = empties[target_name]
        ik.pole_target = empties[pole_name]
        ik.pole_angle = pole_angle
        ik.chain_count = chain_len
        ik.use_tail = True


def setup_root_and_spine(armature_obj, empties):
    pose_bones = armature_obj.pose.bones
    hips_bone_name = BONE_PREFIX + "Hips"
    if hips_bone_name in pose_bones:
        hips = pose_bones[hips_bone_name]
        for c in list(hips.constraints):
            if c.type == "COPY_LOCATION":
                hips.constraints.remove(c)
        c = hips.constraints.new("COPY_LOCATION")
        c.target = empties["TGT_hips_center"]


def reset_to_bind_pose(armature_obj):
    """Force every bone back to its neutral rest pose. This matters because
    unlinking a baked-in animation (like a Mixamo dance clip) does NOT reset
    the character to standing neutral - it freezes whatever pose was showing
    at that moment, which then contaminates bones we're not directly driving
    (shoulders/upper arms), making them point the wrong way."""
    bpy.context.view_layer.objects.active = armature_obj
    prev_mode = armature_obj.mode
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.select_all(action="SELECT")
    bpy.ops.pose.transforms_clear()
    bpy.ops.object.mode_set(mode=prev_mode if prev_mode != "POSE" else "OBJECT")


def main():
    with open(JSON_PATH, "r") as f:
        data = json.load(f)

    if ARMATURE_NAME not in bpy.data.objects:
        raise RuntimeError(f"No object named '{ARMATURE_NAME}' found.")
    armature_obj = bpy.data.objects[ARMATURE_NAME]

    print("Resetting armature to neutral bind pose...")
    reset_to_bind_pose(armature_obj)

    xy_scale = measure_character_height(armature_obj)
    z_scale = xy_scale * Z_SCALE_FACTOR

    print("Creating target empties...")
    empties = create_empties()

    print("Animating empties from keypoint data...")
    animate_empties(data, empties, armature_obj, xy_scale, z_scale)

    print("Setting up IK constraints on arms and legs...")
    setup_ik(armature_obj, empties)

    print("Setting up hip follow constraint (spine left free for now)...")
    setup_root_and_spine(armature_obj, empties)

    bpy.context.scene.frame_set(1)
    print("Done. Switch to the Layout tab and press Play to preview.")


main()