"""
eval_retarget.py - how faithfully does the animated 3D character follow the detected pose?
Run with the bpy python:  python eval_retarget.py <animated.glb> <keypoints.json>
Measures (front view, i.e. what the camera sees):
  * limb angle error  : angle between each character limb and the same limb in the video (degrees)
  * within-15 / within-30 : % of limb-frames closer than 15 / 30 degrees
  * foot floating     : mean height of the lowest foot above its own lowest point (cm-ish, fraction of leg length)
  * foot sliding      : mean horizontal speed of a foot while it is on the ground (fraction of leg length per second)
"""
import sys, json, math
import numpy as np
import bpy
glb, kp = sys.argv[-2], sys.argv[-1]
d = json.load(open(kp)); fps = d["fps"]; W, H = d["width"], d["height"]; asp = W / H
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = int(round(d["fps"]))      # so the GLB's seconds map back to the source frame numbers
bpy.ops.import_scene.gltf(filepath=glb)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
act = arm.animation_data.action if arm.animation_data else None
f0 = int(round(act.frame_range[0])) if act else 1       # a GLB's animation starts at its first key, not at frame 1
print('animation starts at frame', f0)
pre = next((b.name[:-4] for b in arm.pose.bones if b.name.endswith("Hips")), "")
LIMBS = {  # name: (char bone a, char bone b, mp idx a, mp idx b)
    "L upper arm": ("LeftArm", "LeftForeArm", 11, 13), "L forearm": ("LeftForeArm", "LeftHand", 13, 15),
    "R upper arm": ("RightArm", "RightForeArm", 12, 14), "R forearm": ("RightForeArm", "RightHand", 14, 16),
    "L thigh": ("LeftUpLeg", "LeftLeg", 23, 25), "L shin": ("LeftLeg", "LeftFoot", 25, 27),
    "R thigh": ("RightUpLeg", "RightLeg", 24, 26), "R shin": ("RightLeg", "RightFoot", 26, 28),
    "spine": ("Hips", "Spine2", None, None),
}
frames = [f for f in d["frames"] if f["landmarks"]]
sc = bpy.context.scene
dirs = {k: [] for k in LIMBS}; errs = {k: [] for k in LIMBS}; foot = {"L": [], "R": []}; leglen = []
def head_w(n):
    pb = arm.pose.bones[pre + n]; return np.array(arm.matrix_world @ pb.head)
for fe in frames:
    sc.frame_set(f0 + fe["frame_index"])
    L = fe["landmarks"]
    def src(i): return np.array([(L[i]["x"] - .5) * asp, 1 - L[i]["y"]])
    vis = lambda i: L[i]["visibility"]
    for k, (a, b, ia, ib) in LIMBS.items():
        pa, pbb = head_w(a), head_w(b)
        cv = np.array([pbb[0] - pa[0], pbb[2] - pa[2]])
        dirs[k].append(cv / max(np.linalg.norm(cv), 1e-9))
        if ia is None:
            sv = (src(11) + src(12)) / 2 - (src(23) + src(24)) / 2; ok = min(vis(11), vis(12), vis(23), vis(24)) > .6
        else:
            sv = src(ib) - src(ia); ok = min(vis(ia), vis(ib)) > .6
        if not ok or np.linalg.norm(cv) < 1e-6 or np.linalg.norm(sv) < 1e-4: continue
        c = np.dot(cv, sv) / (np.linalg.norm(cv) * np.linalg.norm(sv))
        errs[k].append(math.degrees(math.acos(max(-1, min(1, c)))))
    lf, rf = head_w("LeftFoot"), head_w("RightFoot"); foot["L"].append(lf); foot["R"].append(rf)
    leglen.append(np.linalg.norm(head_w("LeftUpLeg") - head_w("LeftLeg")) + np.linalg.norm(head_w("LeftLeg") - lf))
ll = float(np.median(leglen))
print("\n=== limb angle error vs the detected pose (front view) ===")
allv = []
for k, v in errs.items():
    if v:
        v = np.array(v); allv += list(v)
        print(f"{k:12s} median {np.median(v):5.1f} deg   <15deg {100*np.mean(v<15):5.1f}%   <30deg {100*np.mean(v<30):5.1f}%   (n={len(v)})")
allv = np.array(allv)
print(f"{'ALL LIMBS':12s} median {np.median(allv):5.1f} deg   <15deg {100*np.mean(allv<15):5.1f}%   <30deg {100*np.mean(allv<30):5.1f}%")
Lf, Rf = np.array(foot["L"]), np.array(foot["R"])
low = np.minimum(Lf[:, 2], Rf[:, 2]); base = np.percentile(low, 2)
print(f"foot floating: lowest foot mean {np.mean(low-base)/ll*100:.1f}% of leg length above its lowest point, max {np.max(low-base)/ll*100:.0f}%")
sl = []
for F in (Lf, Rf):
    h = F[:, 2] - base
    v = np.linalg.norm(np.diff(F[:, [0, 1]], axis=0), axis=1) * fps / ll
    grounded = (h[1:] < 0.05 * ll)
    if grounded.any(): sl += list(v[grounded])
hipsx = np.array([head_w("Hips")[0] for _ in [0]]) if False else None
sup = []
Lh, Rh = Lf[:, 2] - base, Rf[:, 2] - base
for i in range(1, len(Lf)):
    lowfoot = Lf if Lh[i] <= Rh[i] else Rf
    hmin = min(Lh[i], Rh[i])
    if hmin < 0.05 * ll and (Lh[i-1] if Lh[i] <= Rh[i] else Rh[i-1]) < 0.05 * ll:
        sup.append(np.linalg.norm(lowfoot[i, [0, 1]] - lowfoot[i-1, [0, 1]]) * fps / ll)
print(f"support-foot sliding (the foot that is down): mean {np.mean(sup):.2f}, 90th pct {np.percentile(sup, 90):.2f} leg-lengths/s, n={len(sup)}")
print(f"foot sliding while grounded: mean {np.mean(sl):.2f} leg-lengths/s (0 = perfectly planted), n={len(sl)}")

# jitter: mean angular acceleration of the character's limbs (deg/frame^2) - lower = steadier
acc = []
for k, v in dirs.items():
    v = np.array(v)
    if len(v) < 3: continue
    a = np.degrees(np.arctan2(v[:, 0], v[:, 1])); a = np.unwrap(np.radians(a)); a = np.degrees(a)
    acc += list(np.abs(np.diff(a, 2)))
print(f"jitter (mean limb angular acceleration): {np.mean(acc):.2f} deg/frame^2, 90th pct {np.percentile(acc,90):.2f}")
print("ACCURACY_JSON " + json.dumps({
    "median_deg": round(float(np.median(allv)), 1), "within15": round(float(100 * np.mean(allv < 15)), 1),
    "within30": round(float(100 * np.mean(allv < 30)), 1), "jitter": round(float(np.mean(acc)), 2),
    "foot_slide": round(float(np.mean(sup)), 2) if sup else None, "limb_frames": int(len(allv))}))