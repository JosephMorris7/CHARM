"""
app.py
------
The local server that makes CHARM actually run end-to-end.

Starts a web server on your own machine that:
  1. Serves the website itself (so you just open http://localhost:5000)
  2. Accepts a video upload and runs Stage 1 (extract_pose.py) on it for real
  3. Lists whichever characters you've actually put .fbx files for
  4. Runs Stage 2 (retarget_headless.py) via Blender in the background when
     you click "Render", and serves back the actual rendered video

Run with:
    python app.py

Then open:
    http://localhost:5000
"""

import os
import sys
import glob
import uuid
import json
import shutil
import subprocess
import cv2
from flask import Flask, request, jsonify, send_from_directory, send_file

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
OUTPUTS_DIR = os.path.join(BASE_DIR, "outputs")
CHARACTERS_DIR = os.path.join(BASE_DIR, "characters")
POSE_MODEL_PATH = os.path.join(BASE_DIR, "pose_landmarker.task")
EXTRACT_SCRIPT = os.path.join(BASE_DIR, "pose_detection", "extract_pose.py")
RETARGET_SCRIPT = os.path.join(BASE_DIR, "retarget_headless.py")
PREVIEW_SCRIPT = os.path.join(BASE_DIR, "export_character_preview.py")
MERGE_SCRIPT = os.path.join(BASE_DIR, "merge_scene.py")
WEBSITE_FILE = os.path.join(BASE_DIR, "charm-website-v2.html")
STUDIO_FILE = os.path.join(BASE_DIR, "studio.html")
GAMES_DIR = os.path.join(BASE_DIR, "games")   # games.html, runner.html, city.html, charm_games.js live here

# ----------------------------------------------------------------------
# EDIT THIS to match where Blender is actually installed on your machine.
# This is the one thing you MUST set correctly for rendering to work.
# ----------------------------------------------------------------------
BLENDER_EXE = os.environ.get("CHARM_BLENDER") or r"C:\Program Files\Blender Foundation\Blender 5.1\blender.exe"

os.makedirs(OUTPUTS_DIR, exist_ok=True)

app = Flask(__name__)


@app.route("/")
def home():
    if os.path.exists(WEBSITE_FILE):
        return send_file(WEBSITE_FILE)
    return (
        "<h2>CHARM backend is running.</h2>"
        "<p>Couldn't find charm-website-v2.html next to app.py - copy your "
        "website file into this same folder and refresh.</p>"
    )


@app.route("/games")
def games_home():
    f = os.path.join(GAMES_DIR, "games.html")
    if os.path.exists(f):
        return send_file(f)
    return ("<h2>CHARM backend is running.</h2>"
            "<p>Create a folder called <b>games</b> next to app.py and put games.html, runner.html, "
            "city.html and charm_games.js inside it, then refresh.</p>")


@app.route("/games/<path:filename>")
def games_files(filename):
    return send_from_directory(GAMES_DIR, filename)


@app.route("/studio")
def studio():
    if os.path.exists(STUDIO_FILE):
        return send_file(STUDIO_FILE)
    return (
        "<h2>CHARM backend is running.</h2>"
        "<p>Couldn't find studio.html next to app.py - copy it into this "
        "same folder and refresh.</p>"
    )


@app.route("/api/characters")
def list_characters():
    """Scans the characters/ folder and returns only the ones that actually
    have an .fbx file in them - not just empty placeholder folders.

    Also generates (once, then caches) a small un-animated .glb preview per
    character, so the frontend can show an actual rotating 3D model instead
    of a plain text button. First call after adding a new character is
    slower (Blender runs once); every call after that is instant since the
    .glb is cached on disk."""
    results = []
    if not os.path.isdir(CHARACTERS_DIR):
        return jsonify(results)

    for folder_name in sorted(os.listdir(CHARACTERS_DIR)):
        folder_path = os.path.join(CHARACTERS_DIR, folder_name)
        if not os.path.isdir(folder_path):
            continue
        fbx_files = (glob.glob(os.path.join(folder_path, "*.fbx")) +
                     glob.glob(os.path.join(folder_path, "*.glb")) +
                     glob.glob(os.path.join(folder_path, "*.gltf")))
        if not fbx_files:
            continue

        fbx_path = sorted(fbx_files)[0]
        preview_path = os.path.join(OUTPUTS_DIR, f"preview_{folder_name}.glb")
        preview_url = None

        # a replaced / edited character file must not keep showing its old cached preview
        if os.path.exists(preview_path) and os.path.getmtime(fbx_path) > os.path.getmtime(preview_path):
            try:
                os.remove(preview_path)
            except OSError:
                pass

        if os.path.exists(preview_path):
            preview_url = f"/outputs/{os.path.basename(preview_path)}"
        elif os.path.exists(BLENDER_EXE):
            print(f"Generating 3D preview for '{folder_name}' (first time only)...")
            cmd = [
                BLENDER_EXE, "--background", "-noaudio", "--python", PREVIEW_SCRIPT, "--",
                "--character", fbx_path,
                "--output", preview_path,
            ]
            try:
                result = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
                if result.returncode == 0 and os.path.exists(preview_path):
                    preview_url = f"/outputs/{os.path.basename(preview_path)}"
                else:
                    print(f"Preview generation failed for '{folder_name}':")
                    print(result.stderr[-1000:])
            except subprocess.TimeoutExpired:
                print(f"Preview generation timed out for '{folder_name}'")

        results.append({
            "id": folder_name,
            "name": folder_name.replace("_", " ").title(),
            "file": fbx_path,
            "preview_glb": preview_url,
        })
    return jsonify(results)


@app.route("/api/extract_pose", methods=["POST"])
def extract_pose():
    """Runs Stage 1 for real on an uploaded video."""
    if "video" not in request.files:
        return jsonify({"error": "No video file was sent"}), 400

    video = request.files["video"]
    try:
        n_people = max(0, min(4, int(request.form.get("people", "1"))))   # 0 = auto-detect (up to 4)
    except ValueError:
        n_people = 1
    job_id = uuid.uuid4().hex[:8]
    video_path = os.path.join(OUTPUTS_DIR, f"{job_id}_source.mp4")
    video.save(video_path)

    if not os.path.exists(POSE_MODEL_PATH):
        return jsonify({"error": f"pose_landmarker.task not found at {POSE_MODEL_PATH}"}), 500

    print(f"Running pose extraction using interpreter: {sys.executable}")
    # The heavy pose model + hand tracking are much slower than the lite model on a CPU, so allow up to an hour
    # (override with the CHARM_EXTRACT_TIMEOUT environment variable, in seconds).
    try:
        result = subprocess.run(
            [sys.executable, EXTRACT_SCRIPT,
             "--input", video_path,
             "--output_dir", OUTPUTS_DIR,
             "--model", POSE_MODEL_PATH,
             "--people", str(n_people)],
            capture_output=True, text=True, timeout=int(os.environ.get("CHARM_EXTRACT_TIMEOUT", "3600")),
        )
    except subprocess.TimeoutExpired:
        return jsonify({
            "error": "Pose extraction took too long and was stopped.",
            "details": "Use a shorter clip, or switch pose_landmarker.task back to the lite model "
                       "(pose_landmarker_lite_backup.task), or raise CHARM_EXTRACT_TIMEOUT.",
        }), 500

    # On Windows MediaPipe can crash while the process is shutting down (exit code
    # 3221225477 = 0xC0000005) AFTER all the work is done and the files are written.
    # If the script reported success, treat it as success.
    finished = "Keypoint data saved to" in (result.stdout or "")
    if result.returncode != 0 and finished:
        print(f"NOTE: extract_pose.py exited with code {result.returncode} at shutdown, "
              "but finished and saved its output - continuing.")
    if result.returncode != 0 and not finished:
        print("=== extract_pose.py FAILED ===")
        print(result.stderr)
        print("=== end error ===")
        # MediaPipe prints a lot of harmless INFO/WARNING noise at startup.
        # Pull out the genuinely useful lines (the traceback / actual error)
        # so they aren't buried and truncated in the UI.
        stderr_lines = result.stderr.strip().splitlines()
        meaningful = [
            ln for ln in stderr_lines
            if not ln.startswith(("INFO:", "WARNING: Logging", "W0000", "I0000"))
        ]
        summary = "\n".join(meaningful[-25:]) if meaningful else result.stderr[-1500:]
        return jsonify({
            "error": f"Pose extraction failed (exit code {result.returncode})",
            "details": summary + "\n\nstdout:\n" + result.stdout[-800:],
        }), 500

    base_name = os.path.splitext(os.path.basename(video_path))[0]
    keypoints_path = os.path.join(OUTPUTS_DIR, f"{base_name}_keypoints.json")
    skeleton_video = os.path.join(OUTPUTS_DIR, f"{base_name}_skeleton.mp4")
    face_mesh_video = os.path.join(OUTPUTS_DIR, f"{base_name}_facemesh.mp4")

    if not os.path.exists(keypoints_path):
        return jsonify({"error": "Extraction ran but no keypoints file was produced", "details": result.stdout[-2000:]}), 500

    # facial emotion summary (only present if face tracking ran)
    emo = {"face_enabled": os.path.exists(os.path.join(BASE_DIR, "face_landmarker.task")),
           "emotion_summary": {}, "emotion_timeline": []}
    try:
        with open(keypoints_path, "r") as f:
            kp = json.load(f)
        labels = [fr.get("emotion") for fr in kp["frames"]]
        step = max(1, len(labels) // 150)                      # at most ~150 segments for the UI bar
        emo["emotion_timeline"] = labels[::step]
        emo["emotion_summary"] = kp.get("emotion_summary", {})
    except Exception as ex:
        print("Could not read emotion data:", ex)

    people = None
    pj = os.path.join(OUTPUTS_DIR, f"{base_name}_people.json")
    if n_people != 1 and os.path.exists(pj):
        try:
            people = json.load(open(pj))["people"]
            for p_ in people:
                p_["thumb_url"] = f"/outputs/{os.path.basename(p_['thumb'])}" if p_.get("thumb") and os.path.exists(p_["thumb"]) else None
        except Exception as ex:
            print("Could not read people list:", ex)
    return jsonify({
        **emo,
        "people": people,
        "job_id": job_id,
        "keypoints_path": keypoints_path,
        "skeleton_video_url": f"/outputs/{os.path.basename(skeleton_video)}" if os.path.exists(skeleton_video) else None,
        "face_mesh_video_url": f"/outputs/{os.path.basename(face_mesh_video)}" if os.path.exists(face_mesh_video) else None,
    })


def stitch_frames_to_video(frames_dir, output_path, fps=30):
    """Combines a folder of frame_####.png images into a single mp4.

    Tries 'avc1' (H.264) first since that's what browsers actually play
    natively in a <video> tag - 'mp4v' (MPEG-4 Part 2) produces a technically
    valid mp4 file that Chrome usually refuses to play in-browser, even
    though the file itself isn't broken. Falls back to mp4v only if H.264
    genuinely isn't available on this machine's OpenCV install."""
    frame_files = sorted(glob.glob(os.path.join(frames_dir, "frame_*.png")))
    if not frame_files:
        raise RuntimeError(f"No rendered PNG frames found in {frames_dir}")

    first_frame = cv2.imread(frame_files[0])
    if first_frame is None:
        raise RuntimeError(f"Could not read the first rendered frame: {frame_files[0]}")
    height, width = first_frame.shape[:2]

    used_codec = None
    writer = None
    for codec in ("avc1", "H264", "mp4v"):
        fourcc = cv2.VideoWriter_fourcc(*codec)
        candidate = cv2.VideoWriter(output_path, fourcc, fps, (width, height))
        if candidate.isOpened():
            writer = candidate
            used_codec = codec
            break
        candidate.release()

    if writer is None:
        raise RuntimeError("No usable video codec was found on this machine (tried avc1, H264, mp4v)")

    print(f"Stitching {len(frame_files)} frames using codec: {used_codec}")
    for frame_path in frame_files:
        img = cv2.imread(frame_path)
        if img is not None:
            writer.write(img)
    writer.release()

    if used_codec == "mp4v":
        print("WARNING: only mp4v was available - this file may not play directly "
              "in Chrome's <video> tag, but it will still be a valid file. Use the "
              "download link and open it in VLC to confirm the render actually worked.")



_J = lambda d: d


@app.route("/api/render", methods=["POST"])
def render():
    data = request.get_json(force=True)
    res = _render_one(data.get("keypoints_path"), data.get("character_file"))
    if isinstance(res, tuple):
        return jsonify(res[0]), res[1]
    return jsonify(res)


@app.route("/api/render_multi", methods=["POST"])
def render_multi():
    """Several people in one clip: render each person on their own character, then also merge all the
    animated characters into ONE shared 3D scene."""
    data = request.get_json(force=True)
    jobs = data.get("jobs") or []
    if not jobs:
        return jsonify({"error": "No people to render"}), 400
    from concurrent.futures import ThreadPoolExecutor
    workers = max(1, min(len(jobs), int(os.environ.get("CHARM_RENDER_WORKERS", str(min(4, os.cpu_count() or 2))))))
    with ThreadPoolExecutor(max_workers=workers) as ex_:     # one Blender process per person, running side by side
        results = list(ex_.map(lambda j: _render_one(j.get("keypoints_path"), j.get("character_file"), False), jobs))
    people, glb_files = [], []
    for k, (job, res) in enumerate(zip(jobs, results)):
        if isinstance(res, tuple):
            err = dict(res[0]); err["error"] = f"{job.get('label') or 'Person ' + str(k + 1)}: " + str(err.get("error", "render failed"))
            return jsonify(err), res[1]
        res = dict(res); res["label"] = job.get("label") or f"Person {k + 1}"
        people.append(res)
        if res.get("glb_url"):
            glb_files.append(os.path.join(OUTPUTS_DIR, os.path.basename(res["glb_url"])))
    scene_url = None
    if len(glb_files) == len(jobs) and len(glb_files) > 1 and os.path.exists(MERGE_SCRIPT):
        scene_path = os.path.join(OUTPUTS_DIR, f"scene_{uuid.uuid4().hex[:8]}.glb")
        n = len(glb_files)
        spec = [f"{g}:{(i - (n - 1) / 2.0) * 1.4:.3f}" for i, g in enumerate(glb_files)]   # people stand in a row, 1.4 m apart
        try:
            r = subprocess.run([BLENDER_EXE, "--background", "-noaudio", "--python", MERGE_SCRIPT, "--", scene_path] + spec,
                               capture_output=True, text=True, timeout=600)
            if os.path.exists(scene_path):
                scene_url = f"/outputs/{os.path.basename(scene_path)}"
            else:
                print("scene merge failed:", (r.stdout or "")[-1500:], (r.stderr or "")[-1500:])
        except Exception as ex:
            print("scene merge skipped:", ex)
    return jsonify({"people": people, "scene_glb_url": scene_url})


def _render_one(keypoints_path, character_file, with_accuracy=True):
    """Runs Stage 2 for real: launches Blender in headless mode to retarget
    and render the selected character using the given keypoints."""

    if not keypoints_path or not os.path.exists(keypoints_path):
        return _J({"error": "keypoints_path is missing or the file doesn't exist"}), 400
    if not character_file or not os.path.exists(character_file):
        return _J({"error": "character_file is missing or the file doesn't exist"}), 400
    if not os.path.exists(BLENDER_EXE):
        return _J({"error": f"Blender not found at {BLENDER_EXE} - edit BLENDER_EXE at the top of app.py"}), 500

    job_id = uuid.uuid4().hex[:8]
    output_path = os.path.join(OUTPUTS_DIR, f"render_{job_id}.mp4")
    glb_path = os.path.join(OUTPUTS_DIR, f"render_{job_id}.glb")

    # No --max_frames anymore - now that the pipeline and camera are
    # confirmed working, render the full video instead of the 60-frame
    # test clip used earlier. --glb_output also produces an interactive
    # 3D file the frontend can show in a rotatable viewer.
    cmd = [
        BLENDER_EXE, "--background", "-noaudio", "--python", RETARGET_SCRIPT, "--",
        "--character", character_file,
        "--json", keypoints_path,
        "--output", output_path,
        "--glb_output", glb_path,
    ]

    try:
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=1200)
    except subprocess.TimeoutExpired as e:
        partial_out = (e.stdout or "")[-3000:] if e.stdout else "(no output captured before timeout)"
        print("=== Blender TIMED OUT after 1200s (20 min) ===")
        print(partial_out)
        print("=== end ===")
        return _J({
            "error": "Blender did not finish within 20 minutes - it likely hung rather than errored",
            "details": partial_out,
        }), 500

    if result.returncode != 0:
        print("=== retarget_headless.py (Blender) FAILED ===")
        print("STDOUT:\n", result.stdout)
        print("STDERR:\n", result.stderr)
        print("=== end error ===")
        return _J({
            "error": "Render failed - see details for Blender's own error output",
            "details": (result.stdout[-3000:] + "\n---STDERR---\n" + result.stderr[-3000:]),
        }), 500

    # Blender renders a PNG frame sequence (not the mp4 directly - see
    # retarget_headless.py for why), so we stitch those frames into an
    # actual video here using OpenCV, same technique as extract_pose.py.
    frames_dir = output_path + "_frames"
    meta_path = output_path + ".meta.json"

    if not os.path.isdir(frames_dir):
        print("=== No frames folder found after Blender ran ===")
        print("STDOUT:\n", result.stdout)
        print("=== end ===")
        return _J({
            "error": "Blender ran without error but no rendered frames were found",
            "details": result.stdout[-3000:],
        }), 500

    fps = 30
    if os.path.exists(meta_path):
        with open(meta_path) as f:
            fps = json.load(f).get("fps", 30)

    try:
        stitch_frames_to_video(frames_dir, output_path, fps=fps)
    except Exception as e:
        return _J({"error": f"Frame stitching failed: {e}"}), 500
    finally:
        shutil.rmtree(frames_dir, ignore_errors=True)
        if os.path.exists(meta_path):
            os.remove(meta_path)

    if not os.path.exists(output_path):
        return _J({"error": "Stitching finished but no output video was produced"}), 500

    glb_url = f"/outputs/{os.path.basename(glb_path)}" if os.path.exists(glb_path) else None
    # lines the retarget script printed about the face / visibility, to show in the Studio
    notes = [ln.strip() for ln in (result.stdout or "").splitlines()
             if ln.startswith(("Face:", "Mean lower-body", "Bone directions from"))]
    accuracy = measure_accuracy(glb_path, keypoints_path) if (glb_url and with_accuracy and os.environ.get('CHARM_ACCURACY', '1') == '1') else None
    return _J({
        "video_url": f"/outputs/{os.path.basename(output_path)}",
        "glb_url": glb_url,
        "notes": notes,
        "accuracy": accuracy,
    })


def measure_accuracy(glb_path, keypoints_path):
    """Optional: re-open the finished animation in Blender and measure how closely every limb follows the
    pose MediaPipe detected (agreement with the DETECTOR, not with ground truth). Never breaks a render."""
    script = os.path.join(BASE_DIR, "eval_retarget.py")
    if not os.path.exists(script):
        return None
    try:
        r = subprocess.run([BLENDER_EXE, "--background", "-noaudio", "--python", script, "--", glb_path, keypoints_path],
                           capture_output=True, text=True, timeout=240)
        for ln in (r.stdout or "").splitlines():
            if ln.startswith("ACCURACY_JSON "):
                return json.loads(ln[len("ACCURACY_JSON "):])
    except Exception as ex:
        print("accuracy check skipped:", ex)
    return None


@app.route("/outputs/<path:filename>")
def serve_output(filename):
    return send_from_directory(OUTPUTS_DIR, filename)


if __name__ == "__main__":
    print("=" * 60)
    print("CHARM backend starting...")
    print(f"Python interpreter: {sys.executable}")
    print(f"Characters folder: {CHARACTERS_DIR}")
    print(f"Blender path set to: {BLENDER_EXE}")
    if not os.path.exists(BLENDER_EXE):
        print("WARNING: that Blender path doesn't exist - rendering will fail")
        print("until you edit BLENDER_EXE near the top of app.py")
    print("Open http://localhost:5000 once this says 'Running on'")
    print("=" * 60)
    app.run(debug=True, port=int(os.environ.get("CHARM_PORT", "5000")), use_reloader=False)
