"""
measure_metrics.py
------------------
Measures the Phase 1 numbers for the Review 2 metrics slide, on one or MORE clips:
  1. Pose detection rate   (frames with a person / total frames)
  2. Extraction time       (only with --video, which also runs Stage 1)
  3. Jitter                (raw keypoints vs the 7-frame moving average that
                            retarget_headless.py uses)
  4. Motion retained       (does smoothing flatten the real movement?)
  5. Bone-length variation (limbs should not stretch/shrink - a plausibility
                            check that needs no ground truth)
  6. Mean landmark visibility (MediaPipe's own confidence)
It also saves a smoothing chart (raw vs smoothed right wrist) per clip.

Put this file next to app.py and run from the project folder:

  python measure_metrics.py --video dance.mp4 test.mp4
  python measure_metrics.py --json outputs\\dance_keypoints.json outputs\\test_keypoints.json
"""

import os
import sys
import json
import time
import argparse
import subprocess

import numpy as np

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
EXTRACT_SCRIPT = os.path.join(BASE_DIR, "pose_detection", "extract_pose.py")
MODEL = os.path.join(BASE_DIR, "pose_landmarker.task")

# shoulders, elbows, wrists, hips, knees, ankles (the joints retargeting uses)
JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]
BONES = [(11, 13), (13, 15), (12, 14), (14, 16), (23, 25), (25, 27), (24, 26), (26, 28)]
RIGHT_WRIST = JOINTS.index(16)
WINDOW = 7  # SMOOTHING_WINDOW in retarget_headless.py


def smooth(a, window=WINDOW):
    """Centred moving average, edges averaged over the frames available -
    same behaviour as smooth_positions() in retarget_headless.py."""
    half = window // 2
    out = np.empty_like(a)
    for i in range(len(a)):
        out[i] = a[max(0, i - half): i + half + 1].mean(axis=0)
    return out


def displacement(a):          # mean frame-to-frame movement per joint
    return np.linalg.norm(np.diff(a, n=1, axis=0), axis=2).mean()


def acceleration(a):          # mean 2nd difference per joint - the usual jitter measure
    return np.linalg.norm(np.diff(a, n=2, axis=0), axis=2).mean()


def rms_motion(a):            # how much the joints move around their mean position
    return float(np.sqrt(((a - a.mean(axis=0)) ** 2).sum(axis=2).mean()))


def bone_cv(P, scale):
    """Average coefficient of variation (%) of 8 limb-bone lengths over time.
    P: (frames, joints, 3) in MediaPipe units; scale converts x,y,z to pixels."""
    cvs = []
    for a, b in BONES:
        d = (P[:, JOINTS.index(a)] - P[:, JOINTS.index(b)]) * scale
        L = np.linalg.norm(d, axis=1)
        cvs.append(100.0 * L.std() / L.mean())
    return float(np.mean(cvs))


def longest_run(frames):
    """Longest stretch of consecutive detected frames (never difference across a gap)."""
    runs, cur = [], []
    for f in frames:
        if f["landmarks"]:
            cur.append(f)
        elif cur:
            runs.append(cur)
            cur = []
    if cur:
        runs.append(cur)
    return max(runs, key=len) if runs else []


def pct_drop(raw, sm):
    return 100.0 * (1.0 - sm / raw) if raw > 0 else 0.0


def run_stage1(video, out_dir):
    """Runs extract_pose.py, times it, and shows the REAL error if it fails."""
    video = os.path.abspath(video)
    if not os.path.exists(video):
        sys.exit(f"Video not found: {video}")
    t0 = time.perf_counter()
    r = subprocess.run(
        [sys.executable, EXTRACT_SCRIPT, "--input", video,
         "--output_dir", out_dir, "--model", MODEL],
        capture_output=True, text=True, encoding="utf-8", errors="replace")
    elapsed = time.perf_counter() - t0
    stdout, stderr = r.stdout or "", r.stderr or ""
    finished = "Keypoint data saved to" in stdout   # printed only after the file is written
    if r.returncode != 0:
        noise = ("INFO:", "WARNING:", "W0000", "I0000")
        real = [ln for ln in stderr.splitlines() if ln.strip() and not ln.startswith(noise)]
        print(f"\nextract_pose.py exit code: {r.returncode}")
        print("--- stdout (last lines) ---")
        print(stdout[-1200:] or "(empty)")
        print("--- real errors (MediaPipe start-up noise removed) ---")
        print("\n".join(real[-25:]) or "(none found)")
        if not finished:
            sys.exit("\nextract_pose.py failed - see the lines above")
        print("\nNOTE: the keypoints file was fully written before the error, "
              "so the numbers below are still valid.")
    base = os.path.splitext(os.path.basename(video))[0]
    return os.path.join(out_dir, f"{base}_keypoints.json"), elapsed, os.path.basename(video)


def analyse(json_path, elapsed, label, out_dir, plot_name):
    with open(json_path) as f:
        data = json.load(f)
    frames = data["frames"]
    total = len(frames)
    detected = sum(1 for fr in frames if fr["landmarks"])
    fps = data.get("fps", 30)
    w, h = data.get("width", 1), data.get("height", 1)
    res = {"clip": label, "frames": total, "detect": 100.0 * detected / total,
           "time": elapsed}

    print(f"\n=== {label} ===")
    print(f"Frames           : {total} @ {fps:.1f} fps ({total / fps:.1f} s of video)")
    print(f"Pose detection   : {detected} / {total} frames = {res['detect']:.1f} %")
    if elapsed is not None:
        print(f"Extraction time  : {elapsed:.1f} s ({total / elapsed:.1f} frames/s, "
              f"{elapsed / (total / fps):.1f} s per second of video, includes model load)")

    run = longest_run(frames)
    if len(run) < 10:
        print("Jitter           : not enough consecutive detected frames to measure")
        return res

    P = np.array([[[fr["landmarks"][j]["x"], fr["landmarks"][j]["y"], fr["landmarks"][j]["z"]]
                   for j in JOINTS] for fr in run])
    S = smooth(P)
    raw, sm = P[:, :, :2], S[:, :, :2]
    scale = np.array([w, h, w], dtype=float)   # z shares the scale of x in MediaPipe

    res["acc"] = pct_drop(acceleration(raw), acceleration(sm))
    res["disp"] = pct_drop(displacement(raw), displacement(sm))
    res["retained"] = 100.0 * rms_motion(sm) / rms_motion(raw)
    res["cv_raw"], res["cv_sm"] = bone_cv(P, scale), bone_cv(S, scale)
    res["vis"] = float(np.mean([[fr["landmarks"][j]["visibility"] for j in JOINTS] for fr in run]))

    print(f"Analysed         : longest detected run = {len(run)} frames, {len(JOINTS)} joints")
    print(f"Jitter (acceleration)        : {res['acc']:.1f} % lower after {WINDOW}-frame smoothing")
    print(f"Jitter (frame-to-frame move) : {res['disp']:.1f} % lower")
    print(f"Motion retained              : {res['retained']:.1f} % of the real movement kept")
    print(f"Bone-length variation (CV)   : raw {res['cv_raw']:.1f} % -> smoothed {res['cv_sm']:.1f} %")
    print(f"Mean landmark visibility     : {res['vis']:.2f} (1.00 = fully confident)")

    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        plt.rcParams["font.size"] = 12
        fig, ax = plt.subplots(figsize=(4.7, 2.2))
        ax.plot(raw[:, RIGHT_WRIST, 1], color="#0B8A7C", alpha=0.7, linewidth=1.2, label="Raw")
        ax.plot(sm[:, RIGHT_WRIST, 1], color="#1E2761", linewidth=2.2, label="Smoothed (7-frame)")
        ax.set_xlabel("Frame")
        ax.set_ylabel("Right wrist y")
        ax.legend(frameon=False, fontsize=10)
        for side in ("top", "right"):
            ax.spines[side].set_visible(False)
        path = os.path.join(out_dir, plot_name)
        fig.savefig(path, dpi=300, bbox_inches="tight")
        plt.close(fig)
        print(f"Chart saved                  : {path}")
    except ImportError:
        print("Chart skipped    : run  pip install matplotlib  and re-run")
    return res


def summary(results):
    ok = [r for r in results if "acc" in r]
    print("\n=== SUMMARY ACROSS CLIPS ===")
    print(f"{'Clip':<18}{'Detect %':>9}{'Time s':>8}{'Jitter -%':>10}{'Motion kept %':>14}{'Bone CV raw>sm':>16}")
    for r in results:
        t = f"{r['time']:.1f}" if r.get("time") is not None else "-"
        if "acc" in r:
            print(f"{r['clip'][:17]:<18}{r['detect']:>9.1f}{t:>8}{r['acc']:>10.1f}"
                  f"{r['retained']:>14.1f}{r['cv_raw']:>9.1f} > {r['cv_sm']:.1f}")
        else:
            print(f"{r['clip'][:17]:<18}{r['detect']:>9.1f}{t:>8}{'(too few frames)':>40}")
    if len(ok) > 1:
        rng = lambda k: f"{min(r[k] for r in ok):.1f}-{max(r[k] for r in ok):.1f}"
        print(f"\nRange over {len(ok)} clips -> detection {rng('detect')} %, "
              f"jitter reduction {rng('acc')} %, motion retained {rng('retained')} %")
    print("Quote real numbers only, and name how many clips they come from.")


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--video", nargs="+", help="video(s) to run Stage 1 on (also times it)")
    g.add_argument("--json", nargs="+", help="existing *_keypoints.json file(s), analysis only")
    ap.add_argument("--out", default="outputs", help="output folder (default: outputs)")
    args = ap.parse_args()

    out_dir = args.out if os.path.isabs(args.out) else os.path.join(BASE_DIR, args.out)
    os.makedirs(out_dir, exist_ok=True)

    jobs = []
    if args.video:
        for v in args.video:
            jobs.append(run_stage1(v, out_dir))
    else:
        for j in args.json:
            jp = os.path.abspath(j)
            jobs.append((jp, None, os.path.basename(jp)))

    results = []
    for jp, elapsed, label in jobs:
        base = os.path.splitext(label)[0]
        name = "smoothing.png" if len(jobs) == 1 else f"smoothing_{base}.png"
        results.append(analyse(jp, elapsed, label, out_dir, name))
    summary(results)


if __name__ == "__main__":
    main()