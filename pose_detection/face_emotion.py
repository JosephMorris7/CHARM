"""
face_emotion.py
---------------
Facial expression tracking for CHARM, built on MediaPipe's FaceLandmarker.

For every video frame it produces:
  * 52 blendshape scores (ARKit-style: jawOpen, mouthSmileLeft, eyeBlinkRight ...), 0..1
    -> these can drive the character's facial shape keys in Blender.
  * an emotion label (neutral / happy / sad / angry / surprised) worked out from those
    scores with simple, transparent rules (see emotion_scores).  It is a heuristic,
    NOT a trained emotion classifier, and has not been validated on a labelled dataset.

A body video usually has a small face, so the face is cropped from the ORIGINAL-resolution
frame around the head found by the pose model, then analysed.

Needs the model file (download once):
  https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task
"""

import os
from collections import Counter

import cv2
import numpy as np
import mediapipe as mp

EMOTIONS = ["neutral", "happy", "sad", "angry", "surprised"]
THRESHOLDS = {"happy": 0.35, "surprised": 0.30, "angry": 0.30, "sad": 0.30}


def _m(b, *names):
    return float(np.mean([b.get(n, 0.0) for n in names]))


def emotion_scores(b):
    """b: dict of blendshape name -> score (0..1). Returns a score per emotion."""
    smile = _m(b, "mouthSmileLeft", "mouthSmileRight")
    cheek = _m(b, "cheekSquintLeft", "cheekSquintRight")
    frown = _m(b, "mouthFrownLeft", "mouthFrownRight")
    brow_down = _m(b, "browDownLeft", "browDownRight")
    inner_up = b.get("browInnerUp", 0.0)
    outer_up = _m(b, "browOuterUpLeft", "browOuterUpRight")
    jaw = b.get("jawOpen", 0.0)
    wide = _m(b, "eyeWideLeft", "eyeWideRight")
    press = _m(b, "mouthPressLeft", "mouthPressRight")
    sneer = _m(b, "noseSneerLeft", "noseSneerRight")
    raise_ = max(inner_up, outer_up)                  # raised brows
    # Raised inner brows alone look "sad" to a naive rule, but a shocked / frightened face has them too.
    # What separates them: shock opens the mouth and eyes; sadness pulls the mouth corners DOWN with a closed mouth.
    mouth_open = min(1.0, jaw * 3.0)
    return {
        "happy": smile + 0.3 * cheek,
        "surprised": 0.35 * jaw + 0.30 * wide + 0.40 * raise_,
        "angry": 0.6 * brow_down + 0.25 * press + 0.25 * sneer,
        "sad": 0.7 * frown + 0.3 * inner_up * (1.0 - mouth_open),
    }


def classify(b):
    scores = emotion_scores(b)
    best, best_ratio = "neutral", 1.0
    for emo, sc in scores.items():
        ratio = sc / THRESHOLDS[emo]
        if ratio > best_ratio:
            best, best_ratio = emo, ratio
    return best


def smooth_labels(labels, window=9):
    """Majority vote over a sliding window so a single noisy frame doesn't flip the label."""
    half = window // 2
    out = []
    for i in range(len(labels)):
        seg = [l for l in labels[max(0, i - half): i + half + 1] if l]
        out.append(Counter(seg).most_common(1)[0][0] if seg else None)
    return out


def summarize(labels):
    seen = [l for l in labels if l]
    if not seen:
        return {}
    c = Counter(seen)
    return {e: round(100.0 * c[e] / len(seen), 1) for e in EMOTIONS if c[e]}


class FaceTracker:
    def __init__(self, model_path):
        self.landmarker = None
        if not model_path or not os.path.exists(model_path):
            print(f"Face tracking OFF: model not found ({model_path}). "
                  "Download face_landmarker.task to enable facial expressions.", flush=True)
            return
        from mediapipe.tasks.python import BaseOptions
        from mediapipe.tasks.python.vision import FaceLandmarker, FaceLandmarkerOptions, RunningMode
        opts = FaceLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=model_path),
            running_mode=RunningMode.IMAGE,       # crops differ in size every frame, so no tracking mode
            num_faces=1,
            output_face_blendshapes=True,
            min_face_detection_confidence=0.3,
            min_face_presence_confidence=0.3,
        )
        self.landmarker = FaceLandmarker.create_from_options(opts)
        print("Face tracking ON (MediaPipe FaceLandmarker, 52 blendshapes).", flush=True)

    @property
    def available(self):
        return self.landmarker is not None

    def _crop(self, frame_bgr, pose):
        H, W = frame_bgr.shape[:2]
        if not pose:
            return frame_bgr, (0, 0, W, H, 1.0)
        nose, le, re = pose[0], pose[7], pose[8]
        head_w = np.hypot((le["x"] - re["x"]) * W, (le["y"] - re["y"]) * H)
        side = int(max(head_w * 3.4, 0.10 * H, 96))
        cx, cy = int(nose["x"] * W), int(nose["y"] * H)
        x0, y0 = max(0, cx - side // 2), max(0, cy - side // 2)
        x1, y1 = min(W, x0 + side), min(H, y0 + side)
        crop = frame_bgr[y0:y1, x0:x1]
        if crop.size == 0:
            return frame_bgr, (0, 0, W, H, 1.0)
        cw, ch = crop.shape[1], crop.shape[0]
        sc = 1.0
        if min(crop.shape[:2]) < 256:                       # small faces detect better when enlarged
            sc = 256.0 / min(crop.shape[:2])
            crop = cv2.resize(crop, None, fx=sc, fy=sc, interpolation=cv2.INTER_CUBIC)
        return crop, (x0, y0, cw, ch, sc)

    def detect_full(self, frame_bgr, pose_landmarks=None):
        """Returns (blendshapes, mesh) or (None, None).
        mesh = 478 (x, y) pairs normalised to the FULL frame (same space as pose landmarks)."""
        if not self.available:
            return None, None
        H, W = frame_bgr.shape[:2]
        crop, (x0, y0, cw, ch, sc) = self._crop(frame_bgr, pose_landmarks)
        rgb = np.ascontiguousarray(cv2.cvtColor(crop, cv2.COLOR_BGR2RGB))
        res = self.landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb))
        if not res.face_blendshapes:
            return None, None
        blend = {c.category_name: round(float(c.score), 3)
                 for c in res.face_blendshapes[0] if c.category_name != "_neutral"}
        mesh = None
        if res.face_landmarks:
            # crop-normalised -> crop pixels (original scale) -> full-frame normalised
            mesh = [((x0 + p.x * cw) / W, (y0 + p.y * ch) / H) for p in res.face_landmarks[0]]
        return blend, mesh

    def detect(self, frame_bgr, pose_landmarks=None):
        """Returns {blendshape: score} or None if no face was found."""
        return self.detect_full(frame_bgr, pose_landmarks)[0]

    def close(self):
        if self.landmarker is not None:
            self.landmarker.close()
