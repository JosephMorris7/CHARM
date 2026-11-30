<div align="center">

<img src="assets/logo.svg" alt="CHARM logo" width="150">

# CHARM

**Character Animation through Retargeted Motion**

Capture real human motion from a video or a webcam and retarget it onto any rigged 3D character.

[**Live demo**](https://josephmorris7.github.io/CHARM/) &nbsp;·&nbsp;
[Games](https://josephmorris7.github.io/CHARM/games/games.html) &nbsp;·&nbsp;
[Live mirror](https://josephmorris7.github.io/CHARM/games/live.html) &nbsp;·&nbsp;
[Releases](https://github.com/JosephMorris7/CHARM/releases) &nbsp;·&nbsp;
[Report a problem](https://github.com/JosephMorris7/CHARM/issues)

![License](https://img.shields.io/badge/license-MIT-75C5DE?style=flat-square)
![Python](https://img.shields.io/badge/python-3.10%2B-3776AB?style=flat-square&logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/backend-Flask-000000?style=flat-square&logo=flask&logoColor=white)
![MediaPipe](https://img.shields.io/badge/tracking-MediaPipe-0097A7?style=flat-square)
![three.js](https://img.shields.io/badge/3D-three.js-000000?style=flat-square&logo=threedotjs&logoColor=white)
![Blender](https://img.shields.io/badge/retarget-Blender-E87D0D?style=flat-square&logo=blender&logoColor=white)

</div>

> **Final-year B.Tech project, Batch 13B, MVGR College of Engineering.**
> CHARM is an academic project. It is free and open source, has no ads, no accounts and no payments.

---

## Contents

1. [What is CHARM?](#what-is-charm)
2. [What you can do with it](#what-you-can-do-with-it)
3. [How it works](#how-it-works)
4. [Tech stack](#tech-stack)
5. [Project structure](#project-structure)
6. [Getting started](#getting-started)
7. [Using the app](#using-the-app)
8. [The games](#the-games)
9. [Character library](#character-library)
10. [Online demo vs. running locally](#online-demo-vs-running-locally)
11. [Known limitations](#known-limitations)
12. [Roadmap](#roadmap)
13. [Credits and licences](#credits-and-licences)

---

## What is CHARM?

Professional motion capture needs suits, camera rigs and a studio budget. CHARM does the same job with an ordinary phone video or webcam.

It reads the human body, both hands and the face from every frame, turns that into joint directions, and drives a rigged 3D character with them. The result is an animation that moves the way you moved, on a character of your choice.

## What you can do with it

| | |
|---|---|
| **Studio** | Upload a video, pick a character, and render a retargeted animation. Supports clips with more than one person. |
| **Live** | Stand in front of your webcam and watch your character copy you in real time: body, fingers and facial expressions. |
| **Games** | Five motion-controlled games where your body is the controller: Runner, Temple Escape, Mine Rush, City and the Live mirror. |
| **Character library** | 14 rigged characters, including monsters, that work in Studio, Live and the games. |

## How it works

```mermaid
flowchart LR
    A[Video or webcam] --> B[MediaPipe<br/>pose, hands, face]
    B --> C[Keypoints<br/>per frame]
    C --> D[Joint direction<br/>solver]
    D --> E[Blender<br/>forward-kinematics retarget]
    E --> F[Animated<br/>3D character]
    C --> G[Browser retarget<br/>three.js, real time]
    G --> H[Live mirror<br/>and games]
```

1. **Capture.** MediaPipe tracks 33 body landmarks, 21 landmarks per hand and the face, frame by frame.
2. **Solve.** The landmarks are converted into bone directions for a Mixamo skeleton. A minimal-rotation solver keeps joints stable. Fingers are measured in the hand's own frame so each of the five fingers stays separate, and the wrist roll is estimated from the hand's orientation.
3. **Retarget.** For Studio, Blender applies the directions to the chosen character and exports the animation. For Live and the games, the same idea runs in the browser with three.js.
4. **Face.** Facial expressions are applied through procedural morph targets, with a gain slider to boost subtle expressions.

## Tech stack

| Layer | Tools |
|---|---|
| Tracking | MediaPipe Tasks (Pose, Hand and Face landmarkers) |
| Backend | Python, Flask, OpenCV |
| Retargeting | Blender (headless, Python scripts) |
| Characters | Mixamo rigs in FBX, previews exported as GLB |
| Browser 3D | three.js, `model-viewer`, GLTFLoader |
| Front end | Plain HTML, CSS and JavaScript (no build step) |
| Hosting (demo) | GitHub Pages |

## Project structure

```text
CHARM/
├── app.py                    Flask server: pages, character API, render pipeline
├── charm-website-v2.html     Landing page
├── studio.html               Studio: upload, choose a character, render and export
├── games/
│   ├── games.html            Games hub
│   ├── live.html             Live webcam mirror
│   ├── runner.html           Runner
│   ├── adventure.html        Temple Escape and Mine Rush (?mode=temple | mine)
│   ├── city.html             City (open world)
│   ├── city_game.js          City missions, weapons, police and wanted system
│   └── charm_games.js        Shared engine: avatars, input, face rig, picker
├── pose_detection/
│   ├── extract_pose.py       Pose extraction from video
│   ├── extract_multi.py      Multi-person extraction
│   └── face_emotion.py       Face expression extraction
├── retarget_ik.py            Retargeting scripts (Blender)
├── retarget_ik_manual.py
├── retarget_headless.py
├── merge_scene.py            Merges several animated characters into one scene
├── export_character_preview.py   Builds the GLB preview of each character
├── eval_retarget.py          Evaluation helpers
├── measure_metrics.py
├── characters/               Rigged character files (stored with Git LFS)
├── *.task                    MediaPipe model files (stored with Git LFS)
├── docs/                     Static build for GitHub Pages (generated by build_pages.py)
├── build_pages.py            Builds docs/ for the online demo
├── assets/                   README images
└── requirements.txt
```

## Getting started

### Requirements

- Windows 10/11 (the paths below are for Windows; Linux and macOS also work with small changes)
- Python 3.10 or newer
- [Blender](https://www.blender.org/download/) (the project was developed with Blender 5.1)
- A modern browser (Chrome or Edge) and a webcam for Live and the games
- [Git LFS](https://git-lfs.com/), so the characters and model files download properly

### Install

```powershell
git lfs install
git clone https://github.com/JosephMorris7/CHARM.git
cd CHARM

python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
```

### Tell CHARM where Blender is

If Blender is not at `C:\Program Files\Blender Foundation\Blender 5.1\blender.exe`, set the path once and reopen the terminal:

```powershell
setx CHARM_BLENDER "C:\Path\To\blender.exe"
```

### Run

```powershell
python app.py
```

Then open **http://127.0.0.1:5000**.

| Address | Page |
|---|---|
| `/` | Landing page |
| `/studio` | Studio |
| `/games` | Games hub |
| `/games/live.html` | Live mirror |

The first time you open Studio, CHARM asks Blender to make a small preview of each character. That takes a little while once, then it is cached.

## Using the app

### Studio

1. **Upload or go live.** Choose a short video where the person is fully in frame. Pick how many people are in it.
2. **Choose a character.** Use the carousel, or assign a different character to each person in a multi-person clip.
3. **Render and export.** A full render can take a few minutes. The result can be previewed in the page.

### Live

1. Allow camera access and choose a character.
2. Stand 2 to 3 metres back so your whole body is visible, with good light.
3. Stand still for a moment to calibrate (press **C** to calibrate again).
4. Move. Use the expression boost slider if facial expressions look too subtle.

## The games

All games work with the keyboard, and with your body through the webcam.

| Game | What it is | Webcam |
|---|---|---|
| **Runner** | Endless 3-lane run at golden hour. Switch lanes, jump barriers, slide under bars, grab coins as it speeds up. | Lean, jump, crouch |
| **Temple Escape** | Race through a ruined jungle temple, take sharp turns, leap chasms and dodge traps while a monster hunts you. | Lean, jump, crouch |
| **Mine Rush** | Ride a runaway mine cart, switch tracks, duck beams and jump gaps with a monster behind you. | Lean, jump, crouch |
| **City** | Free-roam city with traffic and pedestrians. Missions, guns, police and a wanted system, and a mafia boss to take down. | Step, lean, arms mirror you |
| **Live** | Not a game: a real-time mirror of your body, hands and face. | Full body |

Controls in short: arrow keys or **WASD** to move, **Space** to jump, **Down** to slide or duck. Each game shows its own help on screen.

## Character library

Blade Mutant · Blue Bot · Cyber Warrior · Desert Trooper · Diamondhead · Horned Demon · Hulk · Iron Man · Kung Fu Master · Parasite · Plasma Guardian · Spider Man · Street Boy · White Clown

To add your own: create a folder inside `characters/` and put a rigged `.fbx`, `.glb` or `.gltf` in it. It appears in Studio, Live and the games after the next preview is built.

## Online demo vs. running locally

The [online demo](https://josephmorris7.github.io/CHARM/) runs on GitHub Pages, which can only host static files.

| Feature | Online demo | Running locally |
|---|---|---|
| Landing page | Yes | Yes |
| Live mirror | Yes | Yes |
| Games | Yes | Yes |
| Studio: upload and render a video | **No** (needs Python and Blender) | Yes |

To refresh the online demo after changes: `python build_pages.py`, then commit and push the `docs/` folder.

## Known limitations

- Tracking accuracy depends on lighting, camera angle and how much of the body is visible. Fast hand motion and fingers hidden behind each other can still be tracked less accurately.
- Facial expressions are approximate and depend on how each character's face is built. Characters without separate eyes or mouth geometry cannot show every expression.
- Studio rendering needs a local machine with Blender and can take several minutes per clip.
- Some characters are third-party or based on well-known properties and are included for academic demonstration only (see below).

## Roadmap

- [ ] Side Fighter: a side-view arena fight controlled by your punches and kicks
- [ ] Shooter: aim with your hand, fire with a gesture
- [ ] Before and after demo clips on the landing page
- [ ] "Record and render" from the Live page
- [ ] Measured accuracy results in this README

## Credits and licences

**Code** is released under the [MIT License](LICENSE).

**Built with:** [MediaPipe](https://developers.google.com/mediapipe), [three.js](https://threejs.org/), [Blender](https://www.blender.org/), [Flask](https://flask.palletsprojects.com/), [OpenCV](https://opencv.org/) and [model-viewer](https://modelviewer.dev/).

**Characters and animations** come from [Mixamo](https://www.mixamo.com/) and other sources. They belong to their respective creators and owners, are included for academic demonstration only, and are **not** covered by the MIT License. Some character folders carry the model author's name in the file name, for example the Vanguard (T. Choonyung) and Ely (K. Atienza) models. If you are a rights holder and want a model removed, please open an issue.

---

<div align="center">

**CHARM** · Batch 13B · MVGR College of Engineering

</div>
