"""
extract_multi.py  (v2 - faster and much more reliable)
------------------------------------------------------
Multi-person pose extraction for CHARM.

Finds up to 4 people in a video, keeps each person's identity from frame to frame (tracking), and writes ONE
keypoints file per person in exactly the same format the single-person pipeline uses, so every person can be
retargeted onto their own character with retarget_headless.py unchanged.

What is different from v1
  * SPEED   - every person is analysed in their own CPU thread (MediaPipe releases the GIL), crops are taken from
              the ORIGINAL resolution frame, the slow "search everywhere" passes only run when somebody is actually
              missing, and by default every 2nd frame is analysed and the frames in between are interpolated.
  * TRACKING- motion prediction (position + velocity), body-size and clothing-colour matching, one global
              assignment per frame (two tracks can never claim the same body), a lost person is re-acquired
              around where they disappeared, and there is no pile-up of ghost tracks any more.
  * AUTO    - people = 0 means "find out by yourself" (up to 4).

Outputs (in output_dir, <base> = input file name without extension):
    <base>_keypoints.json       person 1  (the left-most person)
    <base>_keypoints_p2.json    person 2 ...
    <base>_people.json          list of the people found
    <base>_skeleton.mp4         black canvas with every person's skeleton in its own colour + label
"""
import json
import math
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
import mediapipe as mp
from mediapipe.tasks.python import BaseOptions
from mediapipe.tasks.python.vision import PoseLandmarker, PoseLandmarkerOptions, RunningMode

COLORS = [(0, 255, 0), (255, 160, 0), (255, 0, 200), (0, 200, 255)]   # BGR: green, blue, magenta, yellow
LANDMARK_NAMES = [
    "NOSE", "LEFT_EYE_INNER", "LEFT_EYE", "LEFT_EYE_OUTER", "RIGHT_EYE_INNER", "RIGHT_EYE", "RIGHT_EYE_OUTER",
    "LEFT_EAR", "RIGHT_EAR", "MOUTH_LEFT", "MOUTH_RIGHT", "LEFT_SHOULDER", "RIGHT_SHOULDER", "LEFT_ELBOW",
    "RIGHT_ELBOW", "LEFT_WRIST", "RIGHT_WRIST", "LEFT_PINKY", "RIGHT_PINKY", "LEFT_INDEX", "RIGHT_INDEX",
    "LEFT_THUMB", "RIGHT_THUMB", "LEFT_HIP", "RIGHT_HIP", "LEFT_KNEE", "RIGHT_KNEE", "LEFT_ANKLE", "RIGHT_ANKLE",
    "LEFT_HEEL", "RIGHT_HEEL", "LEFT_FOOT_INDEX", "RIGHT_FOOT_INDEX",
]
SKELETON = ((11, 12), (11, 13), (13, 15), (12, 14), (14, 16), (11, 23), (12, 24), (23, 24),
            (23, 25), (25, 27), (27, 29), (27, 31), (24, 26), (26, 28), (28, 30), (28, 32))
DEBUG = os.environ.get("CHARM_DEBUG") == "1"


def _log(*a):
    if DEBUG:
        print(*a, flush=True)


_ASPECT = [1.0]            # frame width / height - set per video, so distances are measured in square units
_RJ = {'gate': 0, 'size': 0, 'bones': 0, 'plaus': 0, 'newbone': 0, 'look': 0}
_DIM = [1, 1]              # working frame (width, height) in pixels


def _dist(ax, ay, bx, by):
    return math.hypot((ax - bx) * _ASPECT[0], ay - by)


class _L:
    """a landmark (x, y normalised to the frame, z, visibility)"""
    __slots__ = ("x", "y", "z", "visibility")

    def __init__(s, x, y, z, v):
        s.x, s.y, s.z, s.visibility = x, y, z, v


# ------------------------------------------------------------------------------------------ geometry helpers
def _bbox(lms, thr=0.3):
    xs = [l.x for l in lms if l.visibility > thr]
    ys = [l.y for l in lms if l.visibility > thr]
    if len(xs) < 6:
        return None
    return min(xs), min(ys), max(xs), max(ys)


def _centre(lms):
    """(x, y, torso length) in normalised image units. The torso length is never taken below ~28% of the visible
    body height: somebody seen from the side or leaning towards the camera has a very short 2-D torso."""
    ids = (11, 12, 23, 24)
    cx = sum(lms[i].x for i in ids) / 4.0
    cy = sum(lms[i].y for i in ids) / 4.0
    sx, sy = (lms[11].x + lms[12].x) / 2, (lms[11].y + lms[12].y) / 2
    hx, hy = (lms[23].x + lms[24].x) / 2, (lms[23].y + lms[24].y) / 2
    torso = math.hypot(sx - hx, sy - hy)
    ys = [l.y for l in lms if l.visibility > 0.3]
    body = 0.28 * (max(ys) - min(ys)) if len(ys) >= 6 else 0.0
    return cx, cy, max(torso, body, 0.02)


def _vis(lms):
    """How well the torso is seen. A person in profile hides one shoulder/hip, so the better side also counts."""
    left = (lms[11].visibility + lms[23].visibility) / 2.0
    right = (lms[12].visibility + lms[24].visibility) / 2.0
    both = sum(lms[i].visibility for i in (11, 12, 23, 24)) / 4.0
    return max(both, max(left, right) * 0.9)


def _iou_parts(a, b):
    iw = min(a[2], b[2]) - max(a[0], b[0])
    ih = min(a[3], b[3]) - max(a[1], b[1])
    if iw <= 0 or ih <= 0:
        return 0.0, 0.0
    inter = iw * ih
    aa = (a[2] - a[0]) * (a[3] - a[1])
    ab = (b[2] - b[0]) * (b[3] - b[1])
    return inter / max(aa + ab - inter, 1e-9), inter / max(min(aa, ab), 1e-9)


def _same_body(a, b):
    """True when two skeletons are (mostly) the same physical person: heavy box overlap, or one box inside the
    other AND centred on it. (A small person standing in front of a tall one is NOT the same body.)"""
    ba, bb = _bbox(a), _bbox(b)
    if ba is None or bb is None:
        return False
    iou, cont = _iou_parts(ba, bb)
    if iou > 0.45:
        return True
    hbig = max(ba[3] - ba[1], bb[3] - bb[1])
    d = _dist((ba[0] + ba[2]) / 2, (ba[1] + ba[3]) / 2, (bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2)
    if cont > 0.8 and d < 0.3 * hbig:
        return True
    # two torsos whose centres are almost on top of each other are one person (a duplicate / partial skeleton)
    ca, cb = _centre(a), _centre(b)
    return iou > 0.15 and _dist(ca[0], ca[1], cb[0], cb[1]) < 0.2 * hbig


def _plausible(lms, W, H, vis_min=0.45):
    """Reject skeletons that are really two people stitched together, or that are not a person at all."""
    if _vis(lms) < vis_min:
        return False
    cx0, cy0, tl = _centre(lms)
    if not (0.0 <= cx0 <= 1.0 and 0.0 <= cy0 <= 1.0):          # body centre off-screen: poster, light, fan ...
        return False
    if tl > 0.6 or tl < 0.012:
        return False
    tpx = tl * H

    def L(a, b):
        return math.hypot((lms[a].x - lms[b].x) * W, (lms[a].y - lms[b].y) * H)

    def ok(a, b, k):
        if lms[a].visibility < 0.4 or lms[b].visibility < 0.4:
            return True
        return L(a, b) <= k * tpx

    if not (ok(11, 13, 1.6) and ok(13, 15, 1.6) and ok(12, 14, 1.6) and ok(14, 16, 1.6)
            and ok(23, 25, 2.0) and ok(25, 27, 2.0) and ok(24, 26, 2.0) and ok(26, 28, 2.0)
            and ok(11, 12, 1.9) and ok(23, 24, 1.6)):
        return False
    xs = [l.x * W for l in lms if l.visibility > 0.3]
    ys = [l.y * H for l in lms if l.visibility > 0.3]
    if len(xs) < 8:
        return False
    return (max(xs) - min(xs)) <= 1.5 * (max(ys) - min(ys)) + 0.8 * tpx


def _pack(lms, world):
    return {
        "landmarks": [{"x": l.x, "y": l.y, "z": l.z, "visibility": l.visibility} for l in lms],
        "world": None if world is None else [{"x": w.x, "y": w.y, "z": w.z} for w in world],
    }


def _lerp_pose(a, b, t):
    out = {"landmarks": [], "world": None}
    for la, lb in zip(a["landmarks"], b["landmarks"]):
        d = {k: la[k] * (1 - t) + lb[k] * t for k in ("x", "y", "z")}
        d["visibility"] = min(la["visibility"], lb["visibility"])
        out["landmarks"].append(d)
    if a["world"] and b["world"]:
        out["world"] = [{k: wa[k] * (1 - t) + wb[k] * t for k in wa} for wa, wb in zip(a["world"], b["world"])]
    return out


class _Pose(list):
    """landmark dicts (as stored in the keypoint data) -> objects with .x/.y/.visibility"""
    def __init__(self, dicts):
        super().__init__(_L(d["x"], d["y"], d.get("z", 0.0), d["visibility"]) for d in dicts)


# ------------------------------------------------------------------------------------------ appearance
def _patch_hist(rgb, x0, x1, y0, y1):
    H, W = rgb.shape[:2]
    x0, x1 = int(max(0, x0 * W)), int(min(W, x1 * W))
    y0, y1 = int(max(0, y0 * H)), int(min(H, y1 * H))
    if x1 - x0 < 3 or y1 - y0 < 3:
        return None
    hsv = cv2.cvtColor(rgb[y0:y1, x0:x1], cv2.COLOR_RGB2HSV)
    hist = cv2.calcHist([hsv], [0, 1, 2], None, [12, 4, 4], [0, 180, 0, 256, 0, 256])
    cv2.normalize(hist, hist, 1.0, 0.0, cv2.NORM_L1)
    return hist.astype(np.float32)


def _appearance(lms, rgb):
    """Colour fingerprint of a person: one HSV histogram for the torso and one for the thighs (two people in the same
    top but different trousers are then still told apart). Returns (torso, legs); either may be None."""
    try:
        if min(lms[i].visibility for i in (11, 12, 23, 24)) < 0.4:
            return None
        xs = [lms[i].x for i in (11, 12, 23, 24)]
        ys = [lms[i].y for i in (11, 12, 23, 24)]
        x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
        mx, my = (x1 - x0) * 0.2, (y1 - y0) * 0.1
        torso = _patch_hist(rgb, x0 + mx, x1 - mx, y0 + my, y1 - my)
        legs = None
        if min(lms[i].visibility for i in (25, 26)) > 0.4:
            kx = [lms[i].x for i in (23, 24, 25, 26)]
            ky0 = max(lms[23].y, lms[24].y)
            ky1 = min(lms[25].y, lms[26].y)
            if ky1 > ky0:
                lx0, lx1 = min(kx), max(kx)
                legs = _patch_hist(rgb, lx0 + (lx1 - lx0) * 0.1, lx1 - (lx1 - lx0) * 0.1, ky0 + (ky1 - ky0) * 0.15, ky1 - (ky1 - ky0) * 0.15)
        if torso is None and legs is None:
            return None
        return (torso, legs)
    except Exception:
        return None


def _blend_app(old, new, k=0.1):
    if old is None:
        return new
    if new is None:
        return old
    out = []
    for o_, n_ in zip(old, new):
        out.append(n_ if o_ is None else (o_ if n_ is None else ((1 - k) * o_ + k * n_).astype(np.float32)))
    return tuple(out)


def _app_dist(a, b):
    if a is None or b is None:
        return 0.35                       # unknown: neutral
    ds = [float(cv2.compareHist(x, y, cv2.HISTCMP_BHATTACHARYYA)) for x, y in zip(a, b) if x is not None and y is not None]
    return float(np.mean(ds)) if ds else 0.35


# ------------------------------------------------------------------------------------------ data classes
_SEGS = ((11, 13), (13, 15), (12, 14), (14, 16), (23, 25), (25, 27), (24, 26), (26, 28), (11, 12), (23, 24))


def _seg_lengths(lms, W, H, vmin=0.6):
    """pixel length of every bone that is well visible at both ends"""
    out = {}
    for a, b in _SEGS:
        if lms[a].visibility >= vmin and lms[b].visibility >= vmin:
            out[(a, b)] = math.hypot((lms[a].x - lms[b].x) * W, (lms[a].y - lms[b].y) * H)
    return out


class Obs:
    """one detected skeleton in one frame"""
    __slots__ = ("lms", "world", "cx", "cy", "h", "bbox", "vis", "src", "app")


def make_obs(lms, world, src, W, H, rgb, vis_min=0.45):
    if not _plausible(lms, W, H, vis_min):
        _RJ["plaus"] += 1
        return None
    bb = _bbox(lms)
    if bb is None:
        return None
    o = Obs()
    o.lms, o.world, o.src = lms, world, src
    o.cx, o.cy, tl = _centre(lms)
    o.h = min(1.3, max(bb[3] - bb[1], 3.2 * tl))
    o.bbox, o.vis = bb, _vis(lms)
    o.app = _appearance(lms, rgb)
    # a brand-new skeleton must have sane bones on its own (no history yet): arms/legs within ~half the body
    W_, H_ = _DIM
    for k, v in _seg_lengths(lms, W_, H_, 0.5).items():
        if k not in ((11, 12), (23, 24)) and v > 0.55 * o.h * H_:
            _RJ["newbone"] += 1
            return None
    return o


class Track:
    def __init__(self, tid, ob, fidx):
        self.id = tid
        self.cx, self.cy, self.h = ob.cx, ob.cy, ob.h
        self.vx = self.vy = 0.0
        self.app = ob.app
        self.last = fidx                  # processed-frame counter of the last sighting
        self.hits, self.miss = 1, 0
        self.confirmed = False
        self.series = {}                  # frame_index -> packed pose
        self.hands = {}                   # frame_index -> hands dict
        self.last_lms = ob.lms
        self.fresh = True
        self._hand_job = None
        self.seg = {}                     # bone -> recent lengths (px): this person's own proportions
        self.big = ob.h > 0.45            # large people are read from the full frame, small ones from crops
        self.vis_sum = ob.vis

    def predict(self, gap):
        g = min(gap, 4)
        return self.cx + 0.6 * self.vx * g, self.cy + 0.6 * self.vy * g

    def update(self, ob, fidx):
        gap = max(1, fidx - self.last)
        nvx, nvy = (ob.cx - self.cx) / gap, (ob.cy - self.cy) / gap
        self.vx, self.vy = 0.5 * self.vx + 0.5 * nvx, 0.5 * self.vy + 0.5 * nvy
        self.cx, self.cy = ob.cx, ob.cy
        r_ = ob.h / max(self.h, 1e-3)
        self.h = ob.h if (r_ > 1.6 or r_ < 0.6) and self.miss >= 1 else 0.8 * self.h + 0.2 * ob.h
        if ob.app is not None:
            self.app = _blend_app(self.app, ob.app, 0.08 if _app_dist(self.app, ob.app) < 0.45 else 0.0)
        self.last, self.miss = fidx, 0
        self.hits += 1
        self.learn(ob)
        self.last_lms = ob.lms
        self.vis_sum += ob.vis
        if self.big and self.h < 0.36:
            self.big = False
        elif not self.big and self.h > 0.50:
            self.big = True

    def learn(self, ob):
        for k, v in _seg_lengths(ob.lms, _DIM[0], _DIM[1]).items():
            d = self.seg.setdefault(k, [])
            d.append(v)                 # relative to the person's own height: survives a change of distance
            if len(d) > 60:
                del d[0]

    def accepts(self, ob):
        """Is this skeleton physically like THIS person? A skeleton glued together from two people has bones far
        longer than the person's own - reject it."""
        W, H = _DIM
        if ob.h > 1.7 * self.h + 0.05 and self.miss < 1 and self.hits >= 8:
            return False
        for k, v in _seg_lengths(ob.lms, W, H, 0.5).items():
            d = self.seg.get(k)
            if d is not None and len(d) >= 8:
                ref = float(np.percentile(d, 75))
                if v > 1.5 * ref + 0.012 * H:
                    return False
            elif k not in ((11, 12), (23, 24)) and v > 0.55 * max(self.h, ob.h) * H:
                return False
        return True

    def coast(self):
        self.miss += 1
        self.vx *= 0.7
        self.vy *= 0.7


def _match_cost(tr, ob, fidx):
    gap = max(1, fidx - tr.last)
    px, py = tr.predict(gap)
    sz = max(tr.h, 0.10)
    d = _dist(ob.cx, ob.cy, px, py) / sz                      # in body heights
    gate = 0.55 + 0.25 * min(gap, 6)
    if d > gate:
        _RJ["gate"] += 1
        return None
    lr = abs(math.log(max(ob.h, 1e-3) / max(tr.h, 1e-3)))
    if lr > 0.75 + 0.15 * min(tr.miss, 6) + (0.5 if tr.hits < 8 else 0.0):
        _RJ["size"] += 1
        return None
    if not tr.accepts(ob):
        _RJ["bones"] += 1
        return None
    ad = _app_dist(tr.app, ob.app)
    if tr.app is not None and ob.app is not None and ad > 0.62 and tr.hits >= 6 and os.environ.get('CHARM_HARDLOOK') == '1':
        _RJ["look"] += 1                                      # clearly dressed differently: not the same person
        return None
    return d + 0.35 * lr + 1.3 * ad


# ------------------------------------------------------------------------------------------ detection plumbing
_tls = threading.local()


def _thread_landmarker(model_path):
    lm = getattr(_tls, "img_lm", None)
    if lm is None:
        lm = PoseLandmarker.create_from_options(PoseLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=model_path), running_mode=RunningMode.IMAGE, num_poses=2,
            min_pose_detection_confidence=0.3, min_pose_presence_confidence=0.3))
        _tls.img_lm = lm
    return lm


def _crop_poses(model_path, rgb_full, cx, cy, side, blank=(), keep=None):
    """Look at a square crop (centre cx, cy and side, in pixels of the ORIGINAL frame) blown up to 480 px and
    return every pose found there as (landmarks, world) in full-frame normalised coordinates.
    blank: normalised boxes of OTHER people - they are painted over so the model only sees the person we want.
    keep : normalised box of the wanted person - never painted over, even where it overlaps a blank box."""
    Hf, Wf = rgb_full.shape[:2]
    side = max(48.0, side)
    S = int(round(side))
    ox, oy = int(round(cx - side / 2)), int(round(cy - side / 2))
    pad = max(0, -ox, -oy, ox + S - Wf, oy + S - Hf)
    src = cv2.copyMakeBorder(rgb_full, pad, pad, pad, pad, cv2.BORDER_CONSTANT) if pad else rgb_full
    crop = src[oy + pad:oy + pad + S, ox + pad:ox + pad + S]
    if crop.size == 0:
        return []
    if blank:
        m = np.zeros((S, S), np.uint8)
        hit = False
        for b in blank:
            x0, x1 = int(b[0] * Wf - ox), int(b[2] * Wf - ox)
            y0, y1 = int(b[1] * Hf - oy), int(b[3] * Hf - oy)
            if x1 > 0 and y1 > 0 and x0 < S and y0 < S:
                m[max(0, y0):min(S, y1), max(0, x0):min(S, x1)] = 255
                hit = True
        if hit:
            if keep is not None:
                kx0, kx1 = int(keep[0] * Wf - ox), int(keep[2] * Wf - ox)
                ky0, ky1 = int(keep[1] * Hf - oy), int(keep[3] * Hf - oy)
                px_, py_ = int(0.08 * (kx1 - kx0)), int(0.05 * (ky1 - ky0))
                m[max(0, ky0 - py_):max(0, ky1 + py_), max(0, kx0 - px_):max(0, kx1 + px_)] = 0
            edge = np.concatenate([crop[0], crop[-1], crop[:, 0], crop[:, -1]]).reshape(-1, 3)
            fill = np.median(edge, axis=0).astype(np.uint8)
            crop = crop.copy()
            crop[m > 0] = fill
    crop = np.ascontiguousarray(cv2.resize(crop, (480, 480), interpolation=cv2.INTER_CUBIC if S < 240 else (cv2.INTER_LINEAR if S < 480 else cv2.INTER_AREA)))
    r = _thread_landmarker(model_path).detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=crop))
    out = []
    for k, lms in enumerate(r.pose_landmarks):
        full = [_L((ox + l.x * S) / Wf, (oy + l.y * S) / Hf, l.z * S / Wf, l.visibility) for l in lms]
        world = r.pose_world_landmarks[k] if r.pose_world_landmarks else None
        out.append((full, world))
    return out


def _tiles(Wf, Hf, frac, step_frac=0.5, max_tiles=30):
    side = frac * min(Wf, Hf)
    step = side * step_frac
    xs = list(np.arange(0.0, max(Wf - side, 0) + 1, step)) or [0.0]
    ys = list(np.arange(0.0, max(Hf - side, 0) + 1, step)) or [0.0]
    if xs[-1] + side < Wf - 1:
        xs.append(Wf - side)
    if ys[-1] + side < Hf - 1:
        ys.append(Hf - side)
    tiles = [(x + side / 2, y + side / 2, side) for y in ys for x in xs]
    if len(tiles) > max_tiles:                      # keep it affordable on wide frames
        tiles = tiles[::int(math.ceil(len(tiles) / max_tiles))]
    return tiles


def _scan_tiles(ex, model_path, rgb_full, fracs, skip_boxes=(), blank=(), region=None, sides=None):
    """Search the whole frame in overlapping square tiles (each shown to the model much larger than in the whole
    frame) - this is how small / far-away people are found. Tiles that are already filled by a known person are
    skipped. Returns raw (landmarks, world) detections that are not cut by the tile edge."""
    Hf, Wf = rgb_full.shape[:2]
    jobs = []
    for frac in (fracs if sides is None else [s_ / float(min(Wf, Hf)) for s_ in sides]):
        for (cx, cy, side) in _tiles(Wf, Hf, frac):
            ncx, ncy = cx / Wf, cy / Hf
            if region is not None and not (region[0] <= ncx <= region[2] and region[1] <= ncy <= region[3]):
                continue
            if any(b[0] <= ncx <= b[2] and b[1] <= ncy <= b[3] for b in skip_boxes) and frac >= 0.45:
                continue
            jobs.append((cx, cy, side))

    def run(j):
        cx, cy, side = j
        res = _crop_poses(model_path, rgb_full, cx, cy, side, blank)
        keep = []
        x0, y0 = cx - side / 2, cy - side / 2
        for full, world in res:
            vx = [l.x * Wf for l in full if l.visibility > 0.3]
            vy = [l.y * Hf for l in full if l.visibility > 0.3]
            if not vx:
                continue
            ph = max(vy) - min(vy)
            if ph < 0.40 * side or ph > 1.02 * side:         # too small/large for this tile: unreliable (a part of a bigger person?)
                continue
            m = 0.02 * side                                  # a person cut by the tile edge is only partial
            clipped = (min(vx) < x0 + m and x0 > 1) or (max(vx) > x0 + side - m and x0 + side < Wf - 1) or \
                      (min(vy) < y0 + m and y0 > 1) or (max(vy) > y0 + side - m and y0 + side < Hf - 1)
            if not clipped:
                keep.append((full, world))
        return keep

    out = []
    for r in ex.map(run, jobs):
        out.extend(r)
    return out


def _dedupe(obs):
    obs.sort(key=lambda o: -o.vis)
    keep = []
    for o in obs:
        if all(_dist(o.cx, o.cy, e.cx, e.cy) > 0.17 * max(o.h, e.h) and not _same_body(o.lms, e.lms) for e in keep):
            keep.append(o)
    return keep


def _open_writer(path, fps, size):
    for codec in ("avc1", "H264", "mp4v"):
        try:
            w = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*codec), fps, size)
            if w.isOpened():
                return w
            w.release()
        except Exception:
            continue
    raise RuntimeError("Could not open a video writer with any codec (tried avc1, H264, mp4v)")


# ------------------------------------------------------------------------------------------ people counting
def count_people(input_path, model_path, max_people=4, samples=9):
    """Quick pre-scan used by the 'Auto' mode: look at a handful of frames spread over the clip and report how
    many people are (reliably) there. Returns 1..max_people."""
    cap = cv2.VideoCapture(input_path)
    if not cap.isOpened():
        return 1
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1
    nthreads = max(1, min(4, os.cpu_count() or 2))
    best = []
    with ThreadPoolExecutor(nthreads) as ex, PoseLandmarker.create_from_options(PoseLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=model_path), running_mode=RunningMode.IMAGE,
            num_poses=max_people + 2, min_pose_detection_confidence=0.4, min_pose_presence_confidence=0.4)) as full_lm:
        for k in range(samples):
            cap.set(cv2.CAP_PROP_POS_FRAMES, int((k + 0.5) * n / samples))
            ok, fr = cap.read()
            if not ok:
                continue
            rgb = np.ascontiguousarray(cv2.cvtColor(fr, cv2.COLOR_BGR2RGB))
            Hf, Wf = rgb.shape[:2]
            _ASPECT[0] = Wf / float(Hf)
            _DIM[0], _DIM[1] = Wf, Hf
            obs = []
            r = full_lm.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb))
            for i, lms in enumerate(r.pose_landmarks):
                o = make_obs(list(lms), None, "full", Wf, Hf, rgb, 0.55)
                if o:
                    obs.append(o)
            small = rgb if min(Wf, Hf) <= 720 else cv2.resize(rgb, (int(Wf * 720 / min(Wf, Hf)), int(Hf * 720 / min(Wf, Hf))))
            skip = [o.bbox for o in obs if o.h > 0.45]
            for full, world in _scan_tiles(ex, model_path, small, (0.75, 0.5, 0.34), skip):
                o = make_obs(full, world, "tile", small.shape[1], small.shape[0], small, 0.55)
                if o:
                    obs.append(o)
            best.append(len(_dedupe(obs)))
    cap.release()
    if not best:
        return 1
    best.sort()
    # robust: the second-highest sampled count (one noisy frame cannot add a phantom person)
    return int(max(1, min(max_people, best[-3] if len(best) >= 6 else (best[-2] if len(best) >= 3 else best[-1]))))



# ------------------------------------------------------------------------------------------ main entry point
def _assign(trs, pool, found, pf):
    """Global greedy matching: every skeleton goes to at most one person, cheapest pairs first, and two people can
    never end up on the same body."""
    pairs = []
    for ti, t in enumerate(trs):
        for i, o in enumerate(pool):
            c = _match_cost(t, o, pf)
            if c is not None:
                pairs.append((c, ti, i))
    pairs.sort()
    used = set(id(o) for o in found.values())
    for c, ti, i in pairs:
        t, o = trs[ti], pool[i]
        if t in found or id(o) in used:
            continue
        if any(_same_body(o.lms, f.lms) for f in found.values()):
            continue
        found[t] = o
        used.add(id(o))


def extract_people(input_path, output_dir, model_path, n_people, hand_tracker=None, max_side=1280, hand_stride=2,
                   stride=None, workers=None):
    """n_people: 1..4, or 0 = decide automatically (up to 4).
    stride    : analyse every Nth frame and interpolate the rest (default: about 15 analysed frames per second)."""
    os.makedirs(output_dir, exist_ok=True)
    base = os.path.splitext(os.path.basename(input_path))[0]
    cap = cv2.VideoCapture(input_path)
    if not cap.isOpened():
        raise IOError(f"Could not open video file: {input_path}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    Wf, Hf = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    sc = min(1.0, max_side / max(Wf, Hf)) if max(Wf, Hf) else 1.0
    width, height = max(2, int(Wf * sc) // 2 * 2), max(2, int(Hf * sc) // 2 * 2)
    _ASPECT[0] = width / float(height)
    _DIM[0], _DIM[1] = width, height
    auto = n_people <= 0
    cap_n = 4 if auto else max(1, min(4, int(n_people)))
    if stride is None:
        stride = int(os.environ.get("CHARM_STRIDE", "0")) or max(1, int(round(fps / 15.0)))
    stride = max(1, int(stride))
    nthreads = workers or int(os.environ.get("CHARM_THREADS", "0")) or max(1, min(4, os.cpu_count() or 2))
    print(f"Video: {fps:.1f} fps, {Wf}x{Hf} (working size {width}x{height}), "
          f"{'auto-detecting (up to 4 people)' if auto else f'looking for {cap_n} people'}, "
          f"analysing every {stride} frame(s), {nthreads} threads", flush=True)

    full_image = os.environ.get("CHARM_FULL_IMAGE", "1") == "1"       # per-frame detection: no tracking state that can latch onto the wrong body
    video_opts = PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path=model_path),
                                       running_mode=RunningMode.IMAGE if full_image else RunningMode.VIDEO, num_poses=cap_n + 1,
                                       min_pose_detection_confidence=0.4, min_pose_presence_confidence=0.4,
                                       min_tracking_confidence=0.4)
    tracks = []                           # live tracks (tentative ones that never got confirmed are dropped)
    n_frames, pf, last_ts, t0 = 0, 0, -1, time.time()      # pf = analysed-frame counter
    stats = dict(scans=0, crops=0, revived=0, created=0, t_s1=0.0, t_s2=0.0, t_scan=0.0, t_hand=0.0, t_read=0.0)
    last_scan = -999
    slots = cap_n + 1                     # one spare slot, so a stray detection cannot block a real person

    ex = ThreadPoolExecutor(nthreads)
    hands_ex = ThreadPoolExecutor(nthreads)
    hand_local = threading.local()
    hand_lock = threading.Lock()
    hand_path = getattr(hand_tracker, "path", None)
    hand_cls = type(hand_tracker) if hand_tracker is not None else None
    use_hands = hand_tracker is not None and getattr(hand_tracker, "available", False)

    def hand_detect(args):
        frame_bgr, lms = args
        if hand_path:
            ht = getattr(hand_local, "ht", None)
            if ht is None:
                ht = hand_local.ht = hand_cls(hand_path)
            return ht.detect(frame_bgr, lms)
        with hand_lock:                                   # (old HandTracker without a path: share one, one at a time)
            return hand_tracker.detect(frame_bgr, lms)

    def crop_job(tr, mult):
        bb = _bbox(tr.last_lms)
        gap = max(1, pf - tr.last)
        px, py = tr.predict(gap)
        if bb:
            w_, h_ = (bb[2] - bb[0]) * Wf, (bb[3] - bb[1]) * Hf
            ccx, ccy = (bb[0] + bb[2]) / 2 + (px - tr.cx), (bb[1] + bb[3]) / 2 + (py - tr.cy)
        else:
            w_, h_ = tr.h * Hf * 0.5, tr.h * Hf
            ccx, ccy = px, py
        move = math.hypot(tr.vx * Wf, tr.vy * Hf) * min(gap, 4)
        side = max(max(w_, h_) * 1.35 + 2 * move, tr.h * Hf, 96.0) * mult
        own = _bbox(tr.last_lms)
        keep = None if own is None else (own[0] + (px - tr.cx), own[1] + (py - tr.cy), own[2] + (px - tr.cx), own[3] + (py - tr.cy))
        others = []
        for u in tracks:
            if u is tr or not u.confirmed:
                continue
            ub = _bbox(u.last_lms)
            if ub is not None:
                ux, uy = u.predict(max(1, pf - u.last))
                dx, dy = ux - u.cx, uy - u.cy
                others.append((ub[0] + dx, ub[1] + dy, ub[2] + dx, ub[3] + dy))
        return (ccx * Wf, ccy * Hf, side, tuple(others), keep)

    hand_jobs = []
    _tr = os.environ.get('CHARM_TRACE')
    trace = tuple(int(v) for v in _tr.split('-')) if _tr else None

    def _drain_hands(n=None):
        """collect finished (or, for the oldest n, wait for) hand detections"""
        k = 0
        while hand_jobs and (n is None or k < n):
            t_, fi_, fut = hand_jobs.pop(0)
            k += 1
            try:
                hh = fut.result()
                if hh["left"] or hh["right"]:
                    t_.hands[fi_] = hh
            except Exception as e_:
                print(f"Hand detection failed on frame {fi_}: {e_}", flush=True)

    def adopt(cands, found, confirmed_lost):
        """Unclaimed skeletons: they either belong to a person we lost, or are a new person."""
        for o in cands:
            if any(_same_body(o.lms, f.lms) for f in found.values()):
                continue
            best = None
            for t in confirmed_lost:
                if t in found:
                    continue
                c = _match_cost(t, o, pf)
                if c is None:                             # far from where they vanished: judge by size + clothing
                    lr = abs(math.log(max(o.h, 1e-3) / max(t.h, 1e-3)))
                    ad = _app_dist(t.app, o.app)
                    n_lost = len([x for x in confirmed_lost if x not in found])
                    if lr < 0.6 and o.vis > 0.55 and ad < (0.5 if n_lost == 1 else 0.3):
                        c = 1.5 + ad
                if c is not None and (best is None or c < best[0]):
                    best = (c, t)
            if best is not None:
                found[best[1]] = o
                stats["revived"] += 1
                continue
            # a tentative track already sitting there?
            near = next((t for t in tracks if not t.confirmed and t not in found and _match_cost(t, o, pf) is not None), None)
            if near is not None:
                found[near] = o
            elif len(tracks) < slots:
                nt = Track(len(tracks), o, pf)
                tracks.append(nt)
                found[nt] = o
                stats["created"] += 1

    with PoseLandmarker.create_from_options(video_opts) as lm_full:
        while cap.isOpened():
            if n_frames % stride != 0:
                if not cap.grab():
                    break
                n_frames += 1
                continue
            _t = time.time()
            ok, frame_full = cap.read()
            if not ok:
                break
            frame = frame_full if (frame_full.shape[1], frame_full.shape[0]) == (width, height) else \
                cv2.resize(frame_full, (width, height), interpolation=cv2.INTER_AREA)
            rgb = np.ascontiguousarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
            rgb_full = rgb if frame is frame_full else np.ascontiguousarray(cv2.cvtColor(frame_full, cv2.COLOR_BGR2RGB))
            ts = int(n_frames / fps * 1000)
            ts = ts if ts > last_ts else last_ts + 1
            last_ts = ts

            # ---- 1) small / far people are read from their own crop (one thread each) while the main thread
            #         runs the cheap full-frame pass that finds everybody who is large enough
            stats['t_read'] += time.time() - _t
            _t = time.time()
            futs = []
            for t in tracks:
                if not t.big:
                    futs.append(ex.submit(_crop_poses, model_path, rgb_full, *crop_job(t, 1.0)))
            stats["crops"] += len(futs)
            pool = []
            _img = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
            res = lm_full.detect(_img) if full_image else lm_full.detect_for_video(_img, ts)
            for k, lms in enumerate(res.pose_landmarks):
                o = make_obs([_L(l.x, l.y, l.z, l.visibility) for l in lms],
                             res.pose_world_landmarks[k] if res.pose_world_landmarks else None, "full", width, height, rgb)
                if o:
                    pool.append(o)
            for f in futs:
                for full, world in f.result():
                    o = make_obs(full, world, "crop", width, height, rgb)
                    if o:
                        pool.append(o)
            pool = _dedupe(pool)
            found = {}
            _assign(tracks, pool, found, pf)
            if trace and trace[0] <= n_frames <= trace[1]:
                print(f'f{n_frames} POOL ' + ' | '.join(f'({o.cx:.2f},{o.cy:.2f},h{o.h:.2f},{o.src})' for o in pool), flush=True)
                print(f'f{n_frames} TRACKS ' + ' | '.join(f'T{t.id}{"*" if t.confirmed else "?"}({t.cx:.2f},{t.cy:.2f},h{t.h:.2f},m{t.miss},{"F" if t in found else "-"})' for t in tracks), flush=True)

            stats['t_s1'] += time.time() - _t
            _t = time.time()
            # ---- 2) confirmed people not found yet: look harder around where they should be (bigger windows)
            for mults in ((1.0, 1.8), (1.8, 2.8)):
                todo = [t for t in tracks if t.confirmed and t not in found and (t.big == (mults[0] == 1.0))
                        and (t.miss < 3 or (t.miss < 8 and pf % 2 == 0) or pf % 4 == 0)]
                for mult in mults:
                    todo = [t for t in todo if t not in found]
                    if not todo:
                        break
                    futs = [(t, ex.submit(_crop_poses, model_path, rgb_full, *crop_job(t, mult))) for t in todo]
                    stats["crops"] += len(futs)
                    extra = []
                    for t, f in futs:
                        for full, world in f.result():
                            o = make_obs(full, world, "crop", width, height, rgb, 0.4)
                            if o and all(not _same_body(o.lms, q.lms) for q in extra) and \
                                    all(not _same_body(o.lms, q.lms) for q in found.values()):
                                extra.append(o)
                    _assign(todo, extra, found, pf)
                    pool.extend(extra)

            stats['t_s2'] += time.time() - _t
            _t = time.time()
            # ---- 3) discovery. First: unclaimed skeletons from the passes above (cheap) ...
            confirmed = [t for t in tracks if t.confirmed]
            lost = [t for t in confirmed if t not in found and t.miss >= 1]
            claimed = set(id(o) for o in found.values())
            adopt([o for o in pool if id(o) not in claimed], found, lost)
            # ... then, only while somebody is missing, the expensive tile search (small / far-away people)
            n_known = len([t for t in tracks if t.confirmed or t in found])
            lost = [t for t in confirmed if t not in found]
            need_new = n_known < cap_n                      # somebody has not been found yet
            if need_new or lost or auto:
                worst = min((t.miss for t in lost), default=0)
                if need_new:
                    every = 2 if pf < 24 else (4 if pf < 150 else 10)
                elif lost:
                    every = 4 if worst < 8 else (10 if worst < 40 else 25)
                else:
                    every = 15                              # auto mode: now and then look for newcomers
                if pf - last_scan >= every:
                    last_scan = pf
                    stats["scans"] += 1
                    hard = pf > 20 and need_new
                    blank = [o.bbox for o in found.values()]
                    skip_boxes = [o.bbox for t_, o in found.items() if t_.big]
                    raw = []
                    if need_new or auto:                    # whole frame
                        fracs = (0.75, 0.5, 0.34, 0.24) if hard else (0.75, 0.5, 0.34)
                        raw += _scan_tiles(ex, model_path, rgb_full, fracs, skip_boxes, blank)
                    else:                                   # only around the people who vanished
                        for t_ in lost:
                            bb_ = _bbox(t_.last_lms) or (t_.cx - 0.05, t_.cy - t_.h / 2, t_.cx + 0.05, t_.cy + t_.h / 2)
                            mx_, my_ = 1.2 * t_.h * Hf / Wf, 1.2 * t_.h
                            reg = (bb_[0] - mx_, bb_[1] - my_, bb_[2] + mx_, bb_[3] + my_)
                            raw += _scan_tiles(ex, model_path, rgb_full, None, skip_boxes, blank, reg,
                                               sides=[2.2 * t_.h * Hf, 1.4 * t_.h * Hf])
                    cands = []
                    for full, world in raw:
                        o = make_obs(full, world, "tile", width, height, rgb, 0.4 if (hard or lost) else 0.5)
                        if o:
                            cands.append(o)
                    cands = [o for o in _dedupe(cands) if all(not _same_body(o.lms, f.lms) for f in found.values())]
                    adopt(cands, found, [t for t in confirmed if t not in found])

            stats['t_scan'] += time.time() - _t
            _t = time.time()
            if trace and trace[0] <= n_frames <= trace[1]:
                print(f'f{n_frames} AFTER   ' + ' | '.join(f'T{t.id}({t.cx:.2f},{t.cy:.2f},m{t.miss},{"F" if t in found else "-"})' for t in tracks), flush=True)
            # ---- 4) book-keeping
            for t, o in found.items():
                if t.fresh:
                    t.fresh = False
                    t.last = pf
                else:
                    t.update(o, pf)
                t.series[n_frames] = _pack(o.lms, o.world)
                if not t.confirmed and t.hits >= 3:
                    if len([u for u in tracks if u.confirmed]) < cap_n:
                        t.confirmed = True
                    else:
                        # every slot is taken: a person who has been gone for a while gives way to the new arrival,
                        # who simply carries on that person's recording (the two never overlap in time)
                        stale = [u for u in tracks if u.confirmed and u is not t and u not in found and u.miss >= 6]
                        stale = [u for u in stale if _app_dist(u.app, t.app) < 0.62]
                        if stale:
                            u = min(stale, key=lambda q: _app_dist(q.app, t.app) - 0.01 * q.miss)
                            t.series = {**t.series, **u.series}; t.hands = {**t.hands, **u.hands}   # the earlier recording wins where they overlap
                            for k_, v_ in u.seg.items():
                                t.seg.setdefault(k_, v_)
                            t.hits += u.hits
                            t.confirmed = True
                            tracks.remove(u)
                if use_hands and pf % max(1, hand_stride) == 0:
                    hand_jobs.append((t, n_frames, hands_ex.submit(hand_detect, (frame_full, o.lms))))
                    while len(hand_jobs) > 24:                  # never let the queue (and its frames) grow without bound
                        _drain_hands(1)
            for t in tracks:
                if t not in found:
                    t.coast()
            stats['t_hand'] += time.time() - _t
            tracks[:] = [t for t in tracks if t.confirmed or (not t.confirmed and t.miss < 3)]

            pf += 1
            n_frames += 1
            if pf % 25 == 0:
                print(f"  ... {n_frames} frames done ({time.time() - t0:.0f}s), tracking "
                      f"{len([t for t in tracks if t.confirmed])} people", flush=True)
    cap.release()
    _drain_hands()
    ex.shutdown(wait=False)
    hands_ex.shutdown(wait=False)
    _log("stats", stats, "stride", stride)
    _log("rejects", _RJ)

    # ================================================================ post-processing
    per_track = {i: t.series for i, t in enumerate(tracks) if t.confirmed or len(t.series) >= 3}
    hands_per_track = {i: tracks[i].hands for i in per_track}

    # ---- weed out duplicates: two tracks that sit on the same body in many shared frames are one person ----
    alive = sorted(per_track, key=lambda ti: -len(per_track[ti]))
    kept = []
    for ti in alive:
        dup = False
        for tj in kept:
            shared = [f for f in per_track[ti] if f in per_track[tj]]
            if len(shared) >= 3:
                same = sum(1 for f in shared if _same_body(_Pose(per_track[ti][f]["landmarks"]), _Pose(per_track[tj][f]["landmarks"])))
                if same / len(shared) > 0.3:
                    dup = True
                    break
        if not dup:
            kept.append(ti)
    drop = set(per_track) - set(kept)
    if drop:
        print(f"Dropped {len(drop)} stray / duplicate track(s): " + ", ".join(f"{len(per_track[t])} frames" for t in sorted(drop)), flush=True)

    # ---- keep the best tracks: long-lived, well seen, not tiny ----
    n_proc = max(1, (n_frames + stride - 1) // stride)

    def score(ti):
        s = per_track[ti]
        vis = float(np.mean([min(p["landmarks"][i]["visibility"] for i in (11, 12, 23, 24)) for p in s.values()])) if s else 0
        size = float(np.mean([ (max(l["y"] for l in p["landmarks"] if l["visibility"] > 0.3) - min(l["y"] for l in p["landmarks"] if l["visibility"] > 0.3)) if sum(1 for l in p["landmarks"] if l["visibility"] > 0.3) >= 6 else 0.0 for p in s.values()])) if s else 0
        return len(s) / n_proc * (0.5 + 0.5 * vis) * (0.5 + 0.5 * min(1.0, size / 0.4))

    ranked = sorted(kept, key=lambda ti: -score(ti))
    for ti in per_track:
        _log('track', ti, 'frames', len(per_track[ti]), 'range', min(per_track[ti]), max(per_track[ti]), 'kept' if ti in kept else 'DROPPED')
    min_cov = 0.12 if auto else 0.03
    chosen = [ti for ti in ranked if len(per_track[ti]) / n_proc >= min_cov][:cap_n]
    if not chosen and ranked:
        chosen = ranked[:1]
    order = sorted(chosen, key=lambda ti: float(np.median([p["landmarks"][23]["x"] + p["landmarks"][24]["x"] for p in per_track[ti].values()])))

    # ---- fill the frames between analysed frames (and short misses) so nobody freezes ----
    max_bridge = max(8, int(0.4 * fps) + stride)
    for ti in order:
        series = per_track[ti]
        idxs = sorted(series)
        for a, b in zip(idxs, idxs[1:]):
            if 1 < b - a <= max_bridge:
                pa, pb = series[a], series[b]
                ca, cb = _centre(_Pose(pa["landmarks"])), _centre(_Pose(pb["landmarks"]))
                if math.hypot(ca[0] - cb[0], ca[1] - cb[1]) < 1.2 * max(ca[2], cb[2]) * 3.2:
                    for f in range(a + 1, b):
                        series[f] = _lerp_pose(pa, pb, (f - a) / (b - a))

    # ---- keep a little clear space between neighbouring people ----
    # When two people dance or stand very close, their skeletons touch and the retargeted characters merge into each
    # other. Only the horizontal position of each skeleton is nudged apart (their poses are not touched), smoothly.
    if len(order) >= 2 and os.environ.get("CHARM_NO_SEPARATE") != "1":
        sep_gain = float(os.environ.get("CHARM_SEPARATION", "0.45"))     # centre-to-centre distance, in body heights
        asp = Hf / float(Wf)

        def _torso_x(p_):
            L_ = p_["landmarks"]
            xs_ = [L_[i]["x"] for i in (11, 12, 23, 24) if L_[i]["visibility"] > 0.2]
            return float(np.mean(xs_)) if xs_ else float(np.mean([l_["x"] for l_ in L_]))

        def _body_h(p_):
            ys_ = [l_["y"] for l_ in p_["landmarks"] if l_["visibility"] > 0.3]
            return (max(ys_) - min(ys_)) if len(ys_) >= 6 else 0.0

        shift = {ti: {} for ti in order}
        for f in range(n_frames):
            here = [ti for ti in order if f in per_track[ti]]          # already ordered left -> right
            if len(here) < 2:
                continue
            xs = {ti: _torso_x(per_track[ti][f]) for ti in here}
            hs_ = {ti: _body_h(per_track[ti][f]) for ti in here}
            for _ in range(3):                                       # a few passes so a row of people settles
                xs_sorted = sorted(here, key=lambda t_: xs[t_])
                for a_, b_ in zip(xs_sorted, xs_sorted[1:]):
                    hh = max(0.15, 0.5 * (hs_[a_] + hs_[b_]))
                    need = sep_gain * hh * asp
                    d = xs[b_] - xs[a_]
                    if d < need:
                        push = 0.5 * (need - d)
                        xs[a_] -= push
                        xs[b_] += push
            for ti in here:
                shift[ti][f] = xs[ti] - _torso_x(per_track[ti][f])
        for ti in order:                                              # smooth over time so nothing jitters
            fr = sorted(shift[ti])
            if not fr:
                continue
            arr = np.zeros(n_frames)
            for f in fr:
                arr[f] = shift[ti][f]
            k = np.ones(9) / 9.0
            sm = np.convolve(arr, k, mode="same")
            for f in fr:
                sm_f = max(sm[f], arr[f]) if arr[f] > 0 else min(sm[f], arr[f])   # smoothing must never shrink the gap
                if abs(sm_f) < 1e-4:
                    continue
                for l_ in per_track[ti][f]["landmarks"]:
                    l_["x"] += float(sm_f)
                hd_ = hands_per_track[ti].get(f)
                if hd_:
                    for sd_ in ("left", "right"):
                        if hd_.get(sd_):
                            hd_[sd_]["img"] = [[hx_ + float(sm_f), hy_] for hx_, hy_ in hd_[sd_]["img"]]

    # ---- skeleton overlay, drawn now so every colour / label matches the final person number ----
    overlay_path = os.path.join(output_dir, f"{base}_skeleton.mp4")
    writer = _open_writer(overlay_path, fps, (width, height))
    for f in range(n_frames):
        canvas = np.zeros((height, width, 3), dtype=np.uint8)
        for rank, ti in enumerate(order):
            p = per_track[ti].get(f)
            if not p:
                continue
            L = p["landmarks"]
            col = COLORS[rank % len(COLORS)]
            P = lambda i: (int(L[i]["x"] * width), int(L[i]["y"] * height))
            for a_, b_ in SKELETON:
                cv2.line(canvas, P(a_), P(b_), col, 3)
            for i in range(33):
                cv2.circle(canvas, P(i), 3, (0, 0, 255), -1)
            hd = None
            hs = hands_per_track[ti]
            for off in range(0, stride):
                if (f - off) in hs or (f + off) in hs:
                    hd = hs.get(f - off) or hs.get(f + off)
                    break
            for sd in (("left", "right") if hd else ()):
                if hd[sd]:
                    for hx_, hy_ in hd[sd]["img"]:
                        cv2.circle(canvas, (int(hx_ * width), int(hy_ * height)), 2, (255, 200, 0), -1)
            nx, ny = P(0)
            cv2.putText(canvas, f"P{rank + 1}", (nx - 10, max(20, ny - 30)), cv2.FONT_HERSHEY_SIMPLEX, 0.8, col, 2, cv2.LINE_AA)
        writer.write(canvas)
    writer.release()

    people = []
    for rank, ti in enumerate(order):
        series = per_track[ti]
        frames = []
        for f in range(n_frames):
            p = series.get(f)
            hd = hands_per_track[ti].get(f)
            frames.append({"frame_index": f, "landmarks": p["landmarks"] if p else None,
                           "world": p["world"] if p else None, "face": None, "face_mesh": None,
                           "emotion": None, "hands": hd})
        data = {"source_video": input_path, "fps": fps, "width": width, "height": height,
                "total_frames": n_frames, "landmark_names": LANDMARK_NAMES, "frames": frames,
                "emotion_summary": {}, "person": rank + 1}
        name = f"{base}_keypoints.json" if rank == 0 else f"{base}_keypoints_p{rank + 1}.json"
        path = os.path.join(output_dir, name)
        with open(path, "w") as fh:
            json.dump(data, fh)
        seen = sum(1 for fr in frames if fr["landmarks"] is not None)
        mean_x = float(np.mean([(p["landmarks"][23]["x"] + p["landmarks"][24]["x"]) / 2 for p in series.values()]))
        thumb = None
        try:                                   # a small photo of this person, so you can tell who P1 / P2 / P3 is
            good = [f for f in sorted(series) if min(series[f]["landmarks"][i]["visibility"] for i in (11, 12, 23, 24)) > 0.5] or sorted(series)
            fidx = good[len(good) // 2]
            cap2 = cv2.VideoCapture(input_path)
            cap2.set(cv2.CAP_PROP_POS_FRAMES, fidx)
            okk, img = cap2.read()
            cap2.release()
            if okk:
                H, Wd = img.shape[:2]
                L = series[fidx]["landmarks"]
                xs = [l["x"] for l in L if l["visibility"] > 0.3] or [0.4, 0.6]
                ys = [l["y"] for l in L if l["visibility"] > 0.3] or [0.2, 0.8]
                x0, x1 = max(0, min(xs) - 0.05), min(1, max(xs) + 0.05)
                y0, y1 = max(0, min(ys) - 0.05), min(1, max(ys) + 0.05)
                crop = img[int(y0 * H):int(y1 * H), int(x0 * Wd):int(x1 * Wd)]
                if crop.size:
                    crop = cv2.resize(crop, (max(1, int(crop.shape[1] * 220 / crop.shape[0])), 220))
                    cv2.putText(crop, f"P{rank + 1}", (6, 26), cv2.FONT_HERSHEY_SIMPLEX, 0.9, COLORS[rank % len(COLORS)], 2, cv2.LINE_AA)
                    thumb = os.path.join(output_dir, f"{base}_p{rank + 1}.jpg")
                    cv2.imwrite(thumb, crop)
        except Exception as ex_:
            print("thumbnail skipped:", ex_, flush=True)
        people.append({"id": rank + 1, "label": f"Person {rank + 1}", "keypoints_path": path, "thumb": thumb,
                       "frames_seen": seen, "mean_x": round(mean_x, 3)})
        print(f"Person {rank + 1}: seen in {seen}/{n_frames} frames, x position {mean_x:.2f}", flush=True)

    with open(os.path.join(output_dir, f"{base}_people.json"), "w") as fh:
        json.dump({"people": people, "fps": fps, "width": width, "height": height}, fh)
    if not auto and len(people) < n_people:
        print(f"NOTE: only {len(people)} of the {n_people} people you asked for could be found (the others may be too small, "
              f"blurred or hidden). Set the people count to {len(people)} if that is correct.", flush=True)
    print(f"Found {len(people)} people in {time.time() - t0:.0f}s (tile scans {stats['scans']}, crops {stats['crops']}).", flush=True)
    print(f"Skeleton overlay video saved to: {overlay_path}")
    print(f"Keypoint data saved to: {people[0]['keypoints_path'] if people else ''}")
    return overlay_path, people