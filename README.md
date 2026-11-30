# CHARM

**Live demo:** https://josephmorris7.github.io/CHARM/

**Character Animation through Retargeted Motion** - Batch 13B, MVGR College of Engineering.

CHARM captures real human motion from a video or webcam and retargets it onto rigged 3D (Mixamo) characters.

## Pipeline
Video / webcam -> MediaPipe (pose, hands, face) -> keypoints -> Blender forward-kinematics retarget -> animated character.

## What is inside
- `app.py` - Flask backend (Studio render pipeline, character API)
- `charm-website-v2.html` - landing page
- `studio.html` - Studio: upload a video, pick a character, render and export
- `games/` - Live mirror, Runner, City, Temple Escape, Mine Rush and the Games hub
- `characters/` - rigged character files

## Run it
1. Install Python 3.10+ and Blender.
2. `python -m venv venv` then `venv\Scripts\activate`
3. `pip install -r requirements.txt`
4. If Blender is not at the default path: `setx CHARM_BLENDER "C:\Program Files\Blender Foundation\Blender 5.1\blender.exe"`
5. `python app.py`
6. Open http://127.0.0.1:5000

## Pages
- `/` landing, `/studio` Studio, `/games` Games hub, `/games/live.html` Live

## Credits
MediaPipe, three.js, Blender, Flask, Mixamo.

## License and assets
The source code is released under the MIT License (see `LICENSE`).
Character models and animations (for example from Mixamo, and any characters based on third-party properties) belong to their respective owners and are included for academic demonstration only. They are not covered by the MIT License.
