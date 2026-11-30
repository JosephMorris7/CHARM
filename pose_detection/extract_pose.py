"""
extract_pose.py
----------------
Stage 1 of the pipeline: Pose Detection.

Takes an input video, runs MediaPipe's PoseLandmarker (Tasks API) on every
frame, and produces:
  1. An output video with the skeleton drawn on top (for visual verification)
  2. A JSON file containing the per-frame joint keypoints (the "digital skeleton"
     data that Stage 2 - action classification - and Stage 3 - retargeting -
     will consume)

Requires the pose_landmarker model file. Download once with:
    curl -o pose_landmarker.task -L \
      https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task

Usage:
    python extract_pose.py --input path/to/video.mp4 --output_dir outputs/ \
        --model pose_landmarker.task
"""

import argparse
import faulthandler
import json
import os
import math
import sys
import time

faulthandler.enable()   # if a native library crashes, print where (instead of dying silently)
MAX_SIDE = 960          # phone videos are often 1080x1920+; detection does not need that

import cv2
import numpy as np
import mediapipe as mp
from face_emotion import FaceTracker, classify, smooth_labels, summarize
from mediapipe.tasks.python import BaseOptions
from mediapipe.tasks.python.vision import (
    PoseLandmarker,
    PoseLandmarkerOptions,
    RunningMode,
)

# Bone connections between MediaPipe's 33 pose landmark indices, used only
# for drawing the skeleton overlay on the output video.
POSE_CONNECTIONS = [
    (11, 12), (11, 13), (13, 15), (12, 14), (14, 16),   # shoulders/arms
    (11, 23), (12, 24), (23, 24),                       # torso
    (23, 25), (25, 27), (27, 29), (27, 31),             # left leg
    (24, 26), (26, 28), (28, 30), (28, 32),             # right leg
]

LANDMARK_NAMES = [
    "NOSE", "LEFT_EYE_INNER", "LEFT_EYE", "LEFT_EYE_OUTER",
    "RIGHT_EYE_INNER", "RIGHT_EYE", "RIGHT_EYE_OUTER",
    "LEFT_EAR", "RIGHT_EAR", "MOUTH_LEFT", "MOUTH_RIGHT",
    "LEFT_SHOULDER", "RIGHT_SHOULDER", "LEFT_ELBOW", "RIGHT_ELBOW",
    "LEFT_WRIST", "RIGHT_WRIST", "LEFT_PINKY", "RIGHT_PINKY",
    "LEFT_INDEX", "RIGHT_INDEX", "LEFT_THUMB", "RIGHT_THUMB",
    "LEFT_HIP", "RIGHT_HIP", "LEFT_KNEE", "RIGHT_KNEE",
    "LEFT_ANKLE", "RIGHT_ANKLE", "LEFT_HEEL", "RIGHT_HEEL",
    "LEFT_FOOT_INDEX", "RIGHT_FOOT_INDEX",
]


# ---------------------------------------------------------------- face-mesh drawing
def _conn_pairs(conns):
    return [(c.start, c.end) for c in conns]

try:
    from mediapipe.tasks.python.vision.face_landmarker import FaceLandmarksConnections as _FLC
    FACE_TESS = _conn_pairs(_FLC.FACE_LANDMARKS_TESSELATION)
    FACE_OVAL = _conn_pairs(_FLC.FACE_LANDMARKS_FACE_OVAL)
    FACE_FEATURES = {                                   # BGR colours, like the MediaPipe reference renders
        "brows":  (_conn_pairs(_FLC.FACE_LANDMARKS_LEFT_EYEBROW) + _conn_pairs(_FLC.FACE_LANDMARKS_RIGHT_EYEBROW), (0, 200, 255)),
        "eyes":   (_conn_pairs(_FLC.FACE_LANDMARKS_LEFT_EYE) + _conn_pairs(_FLC.FACE_LANDMARKS_RIGHT_EYE), (255, 255, 0)),
        "irises": (_conn_pairs(_FLC.FACE_LANDMARKS_LEFT_IRIS) + _conn_pairs(_FLC.FACE_LANDMARKS_RIGHT_IRIS), (255, 120, 255)),
        "lips":   (_conn_pairs(_FLC.FACE_LANDMARKS_LIPS), (80, 80, 255)),
    }
except Exception as _ex:                                # mesh drawing is optional
    print(f"Face mesh drawing unavailable: {_ex}", flush=True)
    FACE_TESS, FACE_OVAL, FACE_FEATURES = [], [], {}


def draw_face_mesh(img, mesh, tess_color=(150, 150, 150), thick=1):
    """Draws the full face mask: tessellation + oval + brows/eyes/irises/lips.
    mesh = 478 (x, y) normalised to img. Modifies img in place."""
    if not mesh or not FACE_TESS:
        return
    h, w = img.shape[:2]
    pts = [(int(x * w), int(y * h)) for x, y in mesh]
    n = len(pts)
    def draw(pairs, color, t):
        for a, b in pairs:
            if a < n and b < n:
                cv2.line(img, pts[a], pts[b], color, t, cv2.LINE_AA)
    draw(FACE_TESS, tess_color, 1)
    for pairs, color in FACE_FEATURES.values():
        draw(pairs, color, thick + 1)
    draw(FACE_OVAL, (255, 220, 0), thick + 1)           # the oval face outline


def _open_writer(path, fps, size):
    for codec in ("avc1", "H264", "mp4v"):
        try:
            wr = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*codec), fps, size)
            if wr.isOpened():
                return wr
            wr.release()
        except Exception:
            pass
    return None


CORE = (11, 12, 23, 24, 25, 26)
_PAIRS = ((23, 25, 24, 26), (25, 27, 26, 28), (11, 13, 12, 14), (13, 15, 14, 16))   # L/R limb pairs

def _core_vis(pose):
    return sum(pose[i].visibility for i in CORE) / len(CORE)

def _torso_len(pose, w, h):
    sx = (pose[11].x + pose[12].x) / 2 * w; sy = (pose[11].y + pose[12].y) / 2 * h
    hx = (pose[23].x + pose[24].x) / 2 * w; hy = (pose[23].y + pose[24].y) / 2 * h
    return math.hypot(sx - hx, sy - hy), ((sx + hx) / 2, (sy + hy) / 2)      # centre in pixels

def _asym(world):
    """Tangled skeletons have unequal left/right bone lengths in 3D; 0 = symmetric."""
    if world is None:
        return 0.0
    tot = 0.0
    for a, b, c, d in _PAIRS:
        l1 = math.dist((world[a].x, world[a].y, world[a].z), (world[b].x, world[b].y, world[b].z))
        l2 = math.dist((world[c].x, world[c].y, world[c].z), (world[d].x, world[d].y, world[d].z))
        tot += abs(l1 - l2) / max(l1 + l2, 1e-6)
    return tot / len(_PAIRS)

def _score_pose(pose, world, ref, w, h):
    """Higher = more plausible. ref = (median torso px, last centre px) or None."""
    if pose is None:
        return -1.0
    t, c = _torso_len(pose, w, h)
    if t < 4:
        return -1.0
    sc = _core_vis(pose) - 1.2 * _asym(world)
    if ref is not None:
        mt, pc = ref
        r = t / max(mt, 1e-6)
        ratio = max(r, 1.0 / max(r, 1e-6))
        sc -= 0.3 * min(3.0, ratio - 1.0)                                  # tiny / huge skeleton
        sc -= 0.5 * min(1.0, math.hypot(c[0] - pc[0], c[1] - pc[1]) / max(3.0 * mt, 1.0))   # teleporting
    return sc

def rotated_detect(img_landmarker, rgb, deg, ref, width, height):
    """Cut a window around the person, rotate it by `deg` so a tumbling body is closer to upright,
    detect, and map landmarks (and 3D world landmarks) back to the original orientation."""
    mt, (cx, cy) = ref
    S = int(max(96, 4.6 * mt))
    ox, oy = int(round(cx - S / 2)), int(round(cy - S / 2))
    pad = max(0, -ox, -oy, ox + S - width, oy + S - height)
    src = cv2.copyMakeBorder(rgb, pad, pad, pad, pad, cv2.BORDER_CONSTANT) if pad else rgb
    win = src[oy + pad:oy + pad + S, ox + pad:ox + pad + S]
    if win.size == 0:
        return None
    M = cv2.getRotationMatrix2D((S / 2, S / 2), deg, 1.0)
    rot = cv2.warpAffine(win, M, (S, S), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
    rot = np.ascontiguousarray(cv2.resize(rot, (480, 480)))
    res = img_landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rot))
    if not res.pose_landmarks:
        return None
    Minv = cv2.invertAffineTransform(M)
    A, t = Minv[:, :2], Minv[:, 2]
    pose = []
    for l in res.pose_landmarks[0]:
        px, py = l.x * S, l.y * S
        qx, qy = A[0, 0] * px + A[0, 1] * py + t[0], A[1, 0] * px + A[1, 1] * py + t[1]
        pose.append(_Lm((ox + qx) / width, (oy + qy) / height, l.z * S / width, l.visibility))
    world = None
    if res.pose_world_landmarks:
        world = [_Lm(A[0, 0] * w_.x + A[0, 1] * w_.y, A[1, 0] * w_.x + A[1, 1] * w_.y, w_.z, 1.0)
                 for w_ in res.pose_world_landmarks[0]]
    return pose, world


def _pose_bbox(lms):
    xs=[l.x for l in lms if getattr(l,'visibility',1)>0.3]; ys=[l.y for l in lms if getattr(l,'visibility',1)>0.3]
    if len(xs)<6: return None
    return min(xs),min(ys),max(xs),max(ys)


class _Lm:
    __slots__=("x","y","z","visibility")
    def __init__(s,x,y,z,v): s.x,s.y,s.z,s.visibility=x,y,z,v


def crop_redetect(img_landmarker, rgb, bbox, width, height):
    """Second pass for small subjects: crop a square around the person, re-detect at higher effective
    resolution, map landmarks back to full-frame normalised coordinates. Returns (pose, world) or None."""
    x0n,y0n,x1n,y1n = bbox
    cx,cy = (x0n+x1n)/2*width,(y0n+y1n)/2*height
    side = max((x1n-x0n)*width,(y1n-y0n)*height)*1.5
    side = max(side, 64.0)
    ox,oy = int(round(cx-side/2)), int(round(cy-side/2)); S=int(round(side))
    pad = max(0,-ox,-oy,ox+S-width,oy+S-height)
    src = cv2.copyMakeBorder(rgb,pad,pad,pad,pad,cv2.BORDER_CONSTANT) if pad else rgb
    crop = src[oy+pad:oy+pad+S, ox+pad:ox+pad+S]
    if crop.size==0: return None
    crop = np.ascontiguousarray(cv2.resize(crop,(480,480),interpolation=cv2.INTER_CUBIC if S<480 else cv2.INTER_AREA))
    res = img_landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=crop))
    if not res.pose_landmarks: return None
    out=[_Lm((ox+l.x*S)/width,(oy+l.y*S)/height,l.z*S/width,l.visibility) for l in res.pose_landmarks[0]]
    world = res.pose_world_landmarks[0] if res.pose_world_landmarks else None
    return out, world



HAND_STRIDE = max(1, int(os.environ.get("CHARM_HAND_STRIDE", "2")))   # detect hands every Nth frame (gaps are interpolated)


class HandTracker:
    """Per-hand crops guided by the pose wrists -> MediaPipe HandLandmarker (IMAGE mode).
    Returns {"left": {...}|None, "right": {...}|None}; each has 21 image pts and 21 world pts.
    Missing model / any failure => tracker is simply disabled."""
    def __init__(self, path):
        self.lm = None
        self.path = path if (path and os.path.exists(path)) else None
        if path and os.path.exists(path):
            from mediapipe.tasks.python.vision import HandLandmarker, HandLandmarkerOptions
            self.lm = HandLandmarker.create_from_options(HandLandmarkerOptions(
                base_options=BaseOptions(model_asset_path=path), running_mode=RunningMode.IMAGE,
                num_hands=1, min_hand_detection_confidence=0.3, min_hand_presence_confidence=0.3))
    @property
    def available(self):
        return self.lm is not None
    def close(self):
        if self.lm is not None:
            self.lm.close()
    def detect(self, frame_bgr, pose):
        H, W = frame_bgr.shape[:2]
        out = {"left": None, "right": None}
        for side, (w_, p_, i_) in (("left", (15, 17, 19)), ("right", (16, 18, 20))):
            if pose[w_].visibility < 0.35:
                continue
            wx, wy = pose[w_].x * W, pose[w_].y * H
            tx, ty = (pose[p_].x + pose[i_].x) / 2 * W, (pose[p_].y + pose[i_].y) / 2 * H
            cx, cy = wx * 0.4 + tx * 0.6, wy * 0.4 + ty * 0.6
            # hand size ~ 2.2x wrist->knuckle distance, but at least 12% of the frame height
            half = max(2.2 * np.hypot(tx - wx, ty - wy), 0.12 * H)
            x0, y0, x1, y1 = int(cx - half), int(cy - half), int(cx + half), int(cy + half)
            pad = max(0, -x0, -y0, x1 - W, y1 - H)
            fp = cv2.copyMakeBorder(frame_bgr, pad, pad, pad, pad, cv2.BORDER_CONSTANT) if pad else frame_bgr
            crop = fp[y0 + pad:y1 + pad, x0 + pad:x1 + pad]
            if crop.size == 0:
                continue
            crop = cv2.resize(crop, (256, 256))
            img = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(crop, cv2.COLOR_BGR2RGB))
            r = self.lm.detect(img)
            if not r.hand_landmarks:
                continue
            lm, wl = r.hand_landmarks[0], r.hand_world_landmarks[0]
            # reject a detection whose wrist is far from the pose wrist
            ux, uy = x0 + lm[0].x * 2 * half, y0 + lm[0].y * 2 * half
            if np.hypot(ux - wx, uy - wy) > 1.2 * half:
                continue
            out[side] = {
                "img": [[round((x0 + l.x * 2 * half) / W, 4), round((y0 + l.y * 2 * half) / H, 4)] for l in lm],
                "world": [[round(l.x, 4), round(l.y, 4), round(l.z, 4)] for l in wl],
                "mp_label": r.handedness[0][0].category_name if r.handedness else None,
            }
        return out


def extract_pose_from_video(input_path: str, output_dir: str, model_path: str, face_model_path: str = None):
    os.makedirs(output_dir, exist_ok=True)

    base_name = os.path.splitext(os.path.basename(input_path))[0]
    overlay_video_path = os.path.join(output_dir, f"{base_name}_skeleton.mp4")
    keypoints_json_path = os.path.join(output_dir, f"{base_name}_keypoints.json")
    face_video_path = os.path.join(output_dir, f"{base_name}_facemesh.mp4")

    cap = cv2.VideoCapture(input_path)
    if not cap.isOpened():
        raise IOError(f"Could not open video file: {input_path}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    # Work at a sane, EVEN size: huge or odd-sized frames can crash H.264 writers.
    scale = min(1.0, MAX_SIDE / max(width, height)) if max(width, height) else 1.0
    width, height = max(2, int(width * scale) // 2 * 2), max(2, int(height * scale) // 2 * 2)
    print(f"Video: {fps:.1f} fps, working size {width}x{height}", flush=True)

    # Try browser-playable H.264 first. 'mp4v' produces a valid file that
    # Chrome refuses to play in a <video> tag, which made the skeleton
    # preview show up as a black player in the dashboard. Each attempt is
    # wrapped, because some OpenCV builds throw rather than just returning
    # an unopened writer when a codec isn't available.
    writer = None
    used_codec = None
    for codec in ("avc1", "H264", "mp4v"):
        try:
            fourcc = cv2.VideoWriter_fourcc(*codec)
            candidate = cv2.VideoWriter(overlay_video_path, fourcc, fps, (width, height))
            if candidate.isOpened():
                writer = candidate
                used_codec = codec
                break
            candidate.release()
        except Exception as e:
            print(f"Codec {codec} unavailable: {e}")
            continue

    if writer is None:
        raise RuntimeError(
            "Could not open a video writer with any codec (tried avc1, H264, mp4v). "
            f"Video size was {width}x{height} at {fps} fps - if width/height are 0, "
            "the input video couldn't be read properly."
        )
    print(f"Writing skeleton overlay using codec: {used_codec}")

    options = PoseLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=model_path),
        running_mode=RunningMode.VIDEO,
        num_poses=1,
    )

    img_options = PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path=model_path),
                                        running_mode=RunningMode.IMAGE, num_poses=1)
    prev_bbox = None
    crop_used = 0
    rot_used = 0
    weak_frames = 0
    torso_hist = []
    score_hist = []
    last_c = (0, 0)
    if face_model_path is None:
        face_model_path = os.path.join(os.path.dirname(os.path.abspath(model_path)), "face_landmarker.task")
    try:
        face = FaceTracker(face_model_path)
    except Exception as ex:                       # face tracking must never break pose extraction
        print(f"Face tracking OFF: {ex}", flush=True)
        face = FaceTracker(None)
    hand_path = os.path.join(os.path.dirname(os.path.abspath(model_path)), "hand_landmarker.task")
    try:
        hands_tr = HandTracker(hand_path)
    except Exception as ex:
        print(f"Hand tracking OFF: {ex}", flush=True)
        hands_tr = HandTracker(None)
    print("Hand tracking:", "ON" if hands_tr.available else "OFF (put hand_landmarker.task next to pose_landmarker.task)", flush=True)
    hands_found = 0
    FACE_SIZE = 480
    face_writer = _open_writer(face_video_path, fps, (FACE_SIZE, FACE_SIZE)) if face.available and FACE_TESS else None
    face_box = None                                # smoothed square crop (cx, cy, half) in working pixels
    face_frames_drawn = 0

    all_frames_data = []
    frame_index = 0
    t_start = time.time()
    last_timestamp_ms = -1

    with PoseLandmarker.create_from_options(options) as landmarker, \
            PoseLandmarker.create_from_options(img_options) as crop_lm:
        while cap.isOpened():
            success, frame = cap.read()
            if not success:
                break

            full_frame = frame                     # original resolution, kept for the face crop
            if frame.shape[1] != width or frame.shape[0] != height:
                frame = cv2.resize(frame, (width, height), interpolation=cv2.INTER_AREA)
            rgb_frame = np.ascontiguousarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
            mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)

            timestamp_ms = int((frame_index / fps) * 1000)
            if timestamp_ms <= last_timestamp_ms:
                timestamp_ms = last_timestamp_ms + 1
            last_timestamp_ms = timestamp_ms

            result = landmarker.detect_for_video(mp_image, timestamp_ms)

            # Blank black canvas - the stick figure is drawn here instead of
            # on top of the original video frame, so the output shows only
            # the skeleton with no background.
            canvas = np.zeros((height, width, 3), dtype=np.uint8)

            frame_landmarks = None
            frame_world = None
            # small subject -> re-detect on a tight crop (much better limbs/hands/feet)
            cropped = None
            try:
                bb = prev_bbox
                if bb is None and result.pose_landmarks:
                    bb = _pose_bbox(result.pose_landmarks[0])
                if bb is not None and (bb[3] - bb[1]) < 0.7 and os.environ.get("CHARM_CROP") == "1":
                    cropped = crop_redetect(crop_lm, rgb_frame, bb, width, height)
            except Exception as ex:
                print(f"Crop pass failed on frame {frame_index}: {ex}", flush=True)
            if cropped is not None:
                crop_used += 1
                pose, world = cropped[0], cropped[1]
                prev_bbox = _pose_bbox(pose) or prev_bbox
            elif result.pose_landmarks:
                pose = result.pose_landmarks[0]
                world = result.pose_world_landmarks[0] if result.pose_world_landmarks else None
                prev_bbox = _pose_bbox(pose) or prev_bbox
            else:
                pose = world = None
            # tumbling / upside-down body: MediaPipe only knows upright people, so retry rotated windows
            if os.environ.get("CHARM_NO_ROT") != "1" and pose is not None:
                try:
                    pose = [_Lm(l.x, l.y, l.z, l.visibility) for l in pose]
                    if world is not None:
                        world = [_Lm(w_.x, w_.y, w_.z, 1.0) for w_ in world]
                    ref = (float(np.median(torso_hist)), last_c) if len(torso_hist) >= 5 else None
                    cur = _score_pose(pose, world, ref, width, height)
                    base_ = float(np.median(score_hist)) if len(score_hist) >= 5 else 1.0   # this clip's own normal
                    if ref is not None and cur < min(0.72, base_ - 0.2):
                        best = (cur, 0, pose, world)
                        for deg in (180, 90, 270, 135, 225, 45, 315):
                            r_ = rotated_detect(crop_lm, rgb_frame, deg, ref, width, height)
                            if r_ is None:
                                continue
                            sc_ = _score_pose(r_[0], r_[1], ref, width, height) - 0.05   # prefer upright when close
                            if sc_ > best[0]:
                                best = (sc_, deg, r_[0], r_[1])
                        if best[1] != 0:
                            pose, world = best[2], best[3]
                            rot_used += 1
                        cur = best[0]
                    if ref is not None and cur < min(0.40, base_ - 0.4):  # nothing plausible: let the retargeter fade this frame out
                        for l_ in pose:
                            l_.visibility *= 0.2
                        weak_frames += 1
                    elif cur >= base_ - 0.15 and cur > 0.3 or (ref is None and sum(pose[i].visibility for i in (11, 12, 23, 24)) / 4 > 0.5):
                        t_, c_ = _torso_len(pose, width, height)
                        torso_hist.append(t_); torso_hist[:] = torso_hist[-30:]; last_c = c_
                        score_hist.append(cur); score_hist[:] = score_hist[-30:]
                except Exception as ex:
                    print(f"Rotation retry failed on frame {frame_index}: {ex}", flush=True)
            if pose is not None:
                frame_landmarks = []
                frame_world = None if world is None else [
                    {"x": w.x, "y": w.y, "z": w.z} for w in world]   # metres, hip-centred, true 3D
                for lm in pose:
                    frame_landmarks.append({
                        "x": lm.x,   # normalized 0-1 (fraction of frame width)
                        "y": lm.y,   # normalized 0-1 (fraction of frame height)
                        "z": lm.z,   # normalized depth, relative to hips
                        "visibility": lm.visibility,
                    })

                for (i, j) in POSE_CONNECTIONS:
                    pt1 = (int(pose[i].x * width), int(pose[i].y * height))
                    pt2 = (int(pose[j].x * width), int(pose[j].y * height))
                    cv2.line(canvas, pt1, pt2, (0, 255, 0), 3)
                for lm in pose:
                    center = (int(lm.x * width), int(lm.y * height))
                    cv2.circle(canvas, center, 4, (0, 0, 255), -1)

            frame_hands = None
            if hands_tr.available and frame_landmarks and frame_index % HAND_STRIDE == 0:
                try:
                    frame_hands = hands_tr.detect(full_frame, pose)
                    if frame_hands["left"] or frame_hands["right"]:
                        hands_found += 1
                    for sd in ("left", "right"):
                        if frame_hands[sd]:
                            for (hx, hy) in frame_hands[sd]["img"]:
                                cv2.circle(canvas, (int(hx * width), int(hy * height)), 2, (255, 200, 0), -1)
                except Exception as ex:
                    print(f"Hand detection failed on frame {frame_index}: {ex}", flush=True)
            frame_face = None
            frame_mesh = None
            if face.available and frame_landmarks:
                try:
                    frame_face, frame_mesh = face.detect_full(full_frame, frame_landmarks)
                except Exception as ex:
                    print(f"Face detection failed on frame {frame_index}: {ex}", flush=True)

            # full face mask (mesh + oval + features) drawn on the skeleton video
            if frame_mesh:
                draw_face_mesh(canvas, frame_mesh)

            # separate close-up "facial mesh extraction" video: mesh over the real face
            if face_writer is not None:
                tile = np.zeros((FACE_SIZE, FACE_SIZE, 3), dtype=np.uint8)
                if frame_mesh:
                    xs = [p[0] * width for p in frame_mesh]
                    ys = [p[1] * height for p in frame_mesh]
                    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
                    half = max(max(xs) - min(xs), max(ys) - min(ys)) * 0.75
                    half = max(half, 24.0)
                    tgt = np.array([cx, cy, half])
                    face_box = tgt if face_box is None else face_box * 0.6 + tgt * 0.4   # steady camera
                    bx, by, bh = face_box
                    # crop from the working-size frame (pad with black if the box leaves the frame)
                    x0, y0, x1, y1 = int(bx - bh), int(by - bh), int(bx + bh), int(by + bh)
                    pad = max(0, -x0, -y0, x1 - width, y1 - height)
                    fp = cv2.copyMakeBorder(frame, pad, pad, pad, pad, cv2.BORDER_CONSTANT) if pad else frame
                    crop = fp[y0 + pad:y1 + pad, x0 + pad:x1 + pad]
                    if crop.size:
                        tile = cv2.resize(crop, (FACE_SIZE, FACE_SIZE), interpolation=cv2.INTER_LINEAR)
                        m2 = [((x * width - x0) / (2 * bh), (y * height - y0) / (2 * bh)) for x, y in frame_mesh]
                        draw_face_mesh(tile, m2, tess_color=(230, 230, 230), thick=1)
                        face_frames_drawn += 1
                    label = frame_face and classify(frame_face)
                    if label:
                        cv2.putText(tile, label.upper(), (12, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 255, 255), 2, cv2.LINE_AA)
                face_writer.write(tile)

            all_frames_data.append({
                "frame_index": frame_index,
                "landmarks": frame_landmarks,  # None if no person detected in this frame
                "world": frame_world,          # 3D metres, hip-centred (None if unavailable)
                "face": frame_face,            # {blendshape: score} or None
                "face_mesh": None if not frame_mesh else
                             [[round(x, 4), round(y, 4)] for x, y in frame_mesh],   # 478 points, normalised
                "emotion": classify(frame_face) if frame_face else None,
                "hands": frame_hands,          # {"left","right"} each {img,world} or None
            })

            writer.write(canvas)
            frame_index += 1
            if frame_index % 25 == 0:
                print(f"  ... {frame_index} frames done ({time.time() - t_start:.0f}s)", flush=True)

    cap.release()
    writer.release()
    if face_writer is not None:
        face_writer.release()
    face.close()
    hands_tr.close()
    print(f"Hands tracked on {hands_found} frames", flush=True)

    # tidy the emotion labels: majority vote over 9 frames so one noisy frame can't flip them
    smoothed = smooth_labels([fr["emotion"] for fr in all_frames_data], window=9)
    for fr, lab in zip(all_frames_data, smoothed):
        fr["emotion"] = lab
    emo_summary = summarize(smoothed)

    output_data = {
        "source_video": input_path,
        "fps": fps,
        "width": width,
        "height": height,
        "total_frames": frame_index,
        "landmark_names": LANDMARK_NAMES,
        "frames": all_frames_data,
        "emotion_summary": emo_summary,
    }

    with open(keypoints_json_path, "w") as f:
        json.dump(output_data, f)

    detected_frames = sum(1 for fr in all_frames_data if fr["landmarks"] is not None)
    print(f"Processed {frame_index} frames (crop re-detect on {crop_used}, rotated re-detect on {rot_used}, unreliable {weak_frames}).")
    print(f"Person detected in {detected_frames}/{frame_index} frames.")
    n_face = sum(1 for fr in all_frames_data if fr["face"])
    if face.available:
        print(f"Face found in {n_face}/{frame_index} frames. Emotions (%): {emo_summary or 'none'}")
    if face_writer is not None and face_frames_drawn:
        print(f"Face mesh video saved to: {face_video_path}")
    elif face_writer is not None:
        try: os.remove(face_video_path)
        except OSError: pass
    print(f"Skeleton overlay video saved to: {overlay_video_path}")
    print(f"Keypoint data saved to: {keypoints_json_path}")

    return overlay_video_path, keypoints_json_path


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Extract human pose keypoints from a video.")
    parser.add_argument("--input", required=True, help="Path to input video file")
    parser.add_argument("--output_dir", default="outputs", help="Directory to save results")
    parser.add_argument("--model", default="pose_landmarker.task", help="Path to the .task model file")
    parser.add_argument("--face_model", default=None, help="Path to face_landmarker.task (default: next to --model)")
    parser.add_argument("--people", type=int, default=1, help="How many people to track: 1 = classic single-person mode (with face/emotion), 2-4 = multi-person, 0 = find out automatically (up to 4)")
    parser.add_argument("--stride", type=int, default=0, help="Multi-person: analyse every Nth frame and interpolate the rest (0 = automatic, ~15 analysed frames per second; 1 = every frame, slowest and most exact)")
    args = parser.parse_args()

    if args.people == 0:                                   # AUTO: a quick scan of a few frames decides 1 vs several people
        import extract_multi
        _n = extract_multi.count_people(args.input, args.model, max_people=4)
        print(f"Auto-detect: {_n} {'person' if _n == 1 else 'people'} found in the clip.", flush=True)
        args.people = _n

    if args.people > 1:
        import extract_multi
        _hp = os.path.join(os.path.dirname(os.path.abspath(args.model)), "hand_landmarker.task")
        try:
            _ht = HandTracker(_hp)
        except Exception as ex:
            print(f"Hand tracking OFF: {ex}", flush=True)
            _ht = HandTracker(None)
        extract_multi.extract_people(args.input, args.output_dir, args.model, min(args.people, 4),
                                     hand_tracker=_ht, max_side=MAX_SIDE, hand_stride=HAND_STRIDE,
                                     stride=args.stride or None)
    else:
        extract_pose_from_video(args.input, args.output_dir, args.model, args.face_model)
    # Output is fully written. Exit immediately so MediaPipe's native clean-up
    # (which can crash on Windows with 0xC0000005) never runs.
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(0)