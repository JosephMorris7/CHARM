"""
shots.py - shot-cut detection and pose-quality gating for CHARM keypoints.

Problem it solves: a film-style clip has many cuts, tiny or upside-down people and motion blur. The pose model then
returns garbage for those frames and the 3D character jerks around. This module

  1. finds the cuts in the source video,
  2. scores every frame (is a body really visible and plausible?),
  3. replaces unreadable frames with the last good pose (or a blend between two good poses for short gaps),
     never blending across a cut,
  4. writes a small quality report into the keypoints file.

Clean single-shot clips are left untouched (nothing falls under the threshold).
Turn it off with the environment variable CHARM_GATING=0.
"""
import copy
import json
import math
import os
import shutil

import cv2
import numpy as np

CORE = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]     # shoulders, elbows, wrists, hips, knees, ankles
MIN_SHOT = 6            # shots shorter than this many frames are merged into the previous one
GOOD_Q = 0.30           # frames scoring below this are treated as unreadable
STRICT_Q = 0.55         # ...inside a shot where most frames are doubtful (flying, tiny or upside-down body)
DOUBTFUL_SHOT = 0.60    # a shot with fewer than this share of readable frames is judged strictly
SHORT_GAP = 4           # gaps up to this many frames are interpolated, longer ones hold the last good pose


# --------------------------------------------------------------------------------------------- cuts
def detect_cuts(video_path):
    """Returns (cut_frames, total_frames). cut_frames = indices of frames that START a new shot."""
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        return [], 0
    prev_h = prev_g = None
    hist_d, pix_d = [], []
    n = 0
    while True:
        ok, f = cap.read()
        if not ok:
            break
        small = cv2.resize(f, (64, 36), interpolation=cv2.INTER_AREA)
        hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
        h = cv2.calcHist([hsv], [0, 1], None, [16, 8], [0, 180, 0, 256])
        cv2.normalize(h, h, 1, 0, cv2.NORM_L1)
        g = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY).astype(np.float32)
        if prev_h is None:
            hist_d.append(0.0); pix_d.append(0.0)
        else:
            hist_d.append(float(cv2.compareHist(prev_h, h, cv2.HISTCMP_BHATTACHARYYA)))
            pix_d.append(float(np.mean(np.abs(g - prev_g))))
        prev_h, prev_g = h, g
        n += 1
    cap.release()
    if n < 2:
        return [], n
    hist_d, pix_d = np.array(hist_d), np.array(pix_d)

    def local_ratio(x, w=8):
        """how many times bigger a frame's change is than the typical change around it"""
        out = np.zeros_like(x)
        for i in range(len(x)):
            nb = np.concatenate([x[max(0, i - w):i], x[i + 1:i + w + 1]])
            out[i] = x[i] / (np.median(nb) + 0.02) if len(nb) else 0.0
        return out
    lh, lp = local_ratio(hist_d), local_ratio(pix_d)
    # a real cut changes the picture far more than the motion around it (fast pans and blur do not)
    cuts = [i for i in range(1, n)
            if pix_d[i] > 12 and ((hist_d[i] > 0.25 and lh[i] >= 3.0) or (hist_d[i] > 0.40 and lp[i] >= 8.0))]
    # keep only the strongest one inside any run of neighbouring frames
    merged = []
    for i in cuts:
        if merged and i - merged[-1] < MIN_SHOT:
            if hist_d[i] > hist_d[merged[-1]]:
                merged[-1] = i
            continue
        merged.append(i)
    return merged, n


# --------------------------------------------------------------------------------------------- scoring
def _vis(lm, i):
    return float(lm[i].get("visibility", 0.0))


def frame_quality(fr, prev_lm=None):
    """0..1 score of how trustworthy this frame's pose is. 0 when no pose was found."""
    lm = fr.get("landmarks")
    if not lm or len(lm) < 33:
        return 0.0
    vis = float(np.mean([_vis(lm, i) for i in CORE]))
    inframe = float(np.mean([1.0 if (0.0 <= lm[i]["x"] <= 1.0 and 0.0 <= lm[i]["y"] <= 1.0) else 0.0 for i in CORE]))
    # a body that is only a few pixels tall carries no usable pose
    sh = np.array([(lm[11]["x"] + lm[12]["x"]) / 2, (lm[11]["y"] + lm[12]["y"]) / 2])
    hp = np.array([(lm[23]["x"] + lm[24]["x"]) / 2, (lm[23]["y"] + lm[24]["y"]) / 2])
    torso = float(np.linalg.norm(sh - hp))
    size = min(1.0, torso / 0.06)
    jump = 0.0
    if prev_lm is not None:
        d = np.mean([math.hypot(lm[i]["x"] - prev_lm[i]["x"], lm[i]["y"] - prev_lm[i]["y"]) for i in CORE])
        jump = min(1.0, d / 0.25)
    return max(0.0, min(1.0, 0.55 * vis + 0.15 * inframe + 0.15 * size + 0.15 * (1.0 - jump)))


# --------------------------------------------------------------------------------------------- gating
def _lerp_frame(a, b, t):
    """Blend the pose of two frames (dict with landmarks/world lists)."""
    out = copy.deepcopy(a)
    for key in ("landmarks", "world"):
        la, lb = a.get(key), b.get(key)
        if la and lb and len(la) == len(lb):
            for i in range(len(la)):
                for c in ("x", "y", "z", "visibility"):
                    if c in la[i] and c in lb[i]:
                        out[key][i][c] = la[i][c] * (1 - t) + lb[i][c] * t
    return out


def apply_gating(keypoints_path, video_path=None, write=True):
    """Detect cuts + score frames + repair unreadable frames. Returns a small summary dict."""
    with open(keypoints_path, "r") as f:
        data = json.load(f)
    frames = data["frames"]
    n = len(frames)
    if n == 0:
        return {"frames": 0}

    cuts = []
    if video_path and os.path.exists(video_path):
        try:
            cuts, _ = detect_cuts(video_path)
        except Exception as ex:                                        # never let cut detection break a run
            print("Shot detection skipped:", ex)
    cuts = [c for c in cuts if 0 < c < n]
    bounds = [0] + cuts + [n]
    shot_of = np.zeros(n, dtype=int)
    for s in range(len(bounds) - 1):
        shot_of[bounds[s]:bounds[s + 1]] = s

    # per-frame quality (the 'jump' term resets at every cut)
    q = np.zeros(n)
    prev = None
    for i, fr in enumerate(frames):
        if i > 0 and shot_of[i] != shot_of[i - 1]:
            prev = None
        q[i] = frame_quality(fr, prev)
        prev = fr.get("landmarks") if fr.get("landmarks") else prev
    thr = np.full(n, GOOD_Q)
    for s_ in range(len(bounds) - 1):
        a_, b_ = bounds[s_], bounds[s_ + 1]
        if b_ > a_ and float(np.mean(q[a_:b_] >= GOOD_Q)) < DOUBTFUL_SHOT:
            thr[a_:b_] = STRICT_Q
    bad = q < thr

    gated = np.zeros(n, dtype=bool)
    repaired = list(frames)
    i = 0
    while i < n:
        if not bad[i]:
            i += 1
            continue
        j = i
        while j < n and bad[j] and shot_of[j] == shot_of[i]:
            j += 1                                                     # [i, j) is a bad run inside one shot
        before = i - 1 if (i - 1 >= 0 and not bad[i - 1] and shot_of[i - 1] == shot_of[i]) else None
        after = j if (j < n and not bad[j] and shot_of[j] == shot_of[i]) else None
        run = j - i
        for k in range(i, j):
            if before is not None and after is not None and run <= SHORT_GAP:
                t = (k - before) / (after - before)
                new = _lerp_frame(frames[before], frames[after], t)
            elif before is not None:
                new = copy.deepcopy(frames[before])                    # hold the last good pose
            elif after is not None:
                new = copy.deepcopy(frames[after])                     # start of a shot: use the first good pose
            else:
                new = None                                             # nothing readable in this shot at all
            if new is None:
                last = next((m for m in range(k - 1, -1, -1) if not gated[m] and not bad[m]), None)
                new = copy.deepcopy(frames[last]) if last is not None else copy.deepcopy(frames[k])
            new["frame_index"] = frames[k].get("frame_index", k)
            for extra in ("face", "face_mesh", "emotion", "hands"):
                if extra in new:
                    new[extra] = None
            new["gated"] = True
            repaired[k] = new
            gated[k] = True
        i = j

    # report
    shots = []
    for s in range(len(bounds) - 1):
        a, b = bounds[s], bounds[s + 1]
        if b - a < 1:
            continue
        shots.append({"start": int(a), "end": int(b), "readable": round(float(1 - bad[a:b].mean()), 2)})
    usable = float(1 - gated.mean())
    summary = {
        "frames": n,
        "shots": len(shots),
        "cuts": [int(c) for c in cuts],
        "usable_fraction": round(usable, 3),
        "held_frames": int(gated.sum()),
        "shot_report": shots,
    }
    if write:
        raw = keypoints_path.replace(".json", "_raw.json")
        if not os.path.exists(raw):
            shutil.copyfile(keypoints_path, raw)                       # keep the untouched extraction
        data["frames"] = repaired
        data["quality"] = summary
        with open(keypoints_path, "w") as f:
            json.dump(data, f)
    return summary


if __name__ == "__main__":                                              # python shots.py <keypoints.json> [video.mp4]
    import sys
    s = apply_gating(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None, write=False)
    print(json.dumps({k: v for k, v in s.items() if k != "shot_report"}, indent=1))
    for sh in s.get("shot_report", []):
        print(sh)
