<div align="center">

<img src="assets/logo.svg" alt="CHARM logo" width="150">

# CHARM

**Character Animation through Retargeted Motion**

Capture real human motion from a video or a webcam and retarget it onto any rigged 3D character.

[**Live demo**](https://josephmorris7.github.io/CHARM/) &nbsp;·&nbsp;
[Games](https://josephmorris7.github.io/CHARM/games/games.html) &nbsp;·&nbsp;
[Live mirror](https://josephmorris7.github.io/CHARM/games/live.html) &nbsp;·&nbsp;
[Storyboard](https://josephmorris7.github.io/CHARM/storyboard.html) &nbsp;·&nbsp;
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
| **Studio** | Upload a video, pick a character and render a retargeted animation. Tracks 1 to 4 people in one clip, each with their own character. Body, hands and face (478 face points) are followed, and the feet are kept on the floor. |
| **Live** | Stand in front of your webcam and watch your character copy you in real time: body, fingers and facial expressions. Views for upper body, face or full body, a rear view, an expression-boost slider, recalibration, and **Record** to save a take. |
| **Group Live** | Two to four people in front of one webcam, each controlling their own character. |
| **Games** | Motion-controlled games where your body is the controller: Runner, Temple Escape, Mine Rush, City and Mom's Morning Mission. Side Fighter and Shooter are listed as coming soon. |
| **Storyboard** | Write a story in plain text and get a short film with your CHARM characters, in 3D or 2D cartoon style. Name the camera angles you want (close-up, over the shoulder, crane, orbit, handheld and more), set the time of day (night, sunset, dawn, fog), and add cuts, fades and slow motion. Subtitles and dialogue, a story library, a free camera, and **Download video**. |
| **Motion Lab** | Pick an action or type it ("walk then backflip", "dance for 10 seconds") and your characters perform it. About 50 hand-built actions, one character or many at once, a motion sheet to line actions up and play them as a sequence, and recording. |
| **My Characters** | Bring your own 3D character (GLB, GLTF, VRM, FBX, DAE, OBJ or a ZIP with textures). Once uploaded it appears in every CHARM feature. |
| **AR** | Place a character in your room through the camera and walk it around. |
| **Fitness Coach** | Live exercise coaching with rep counting and form feedback. |
| **Selfie Avatar** | Put your own face expressions on a character. |
| **Live Mirror intro** | A full-screen introduction page for Live (`games/skyranger.html`) that leads into the webcam mirror. |
| **Character library** | 18 rigged characters, including monsters, that work in Studio, Live, Motion Lab, Storyboard and the games. |
| **Landing page** | An animated project page with an eye-open intro, light and dark mode, and links to every feature. |
| **Works on any screen** | The pages are built to fit laptops, tablets and phones. Studio rendering and some webcam features still need a computer. |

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
├── setup_and_run.bat         One-click setup and launcher (Windows)
├── setup_and_run.sh          One-click setup and launcher (macOS / Linux)
├── app.py                    Flask server: pages, character API, render pipeline
├── charm-website-v2.html     Landing page
├── studio.html               Studio: upload, choose a character, render and export
├── storyboard.html           Storyboard: write a story, choose camera angles, get a 3D film
├── games/
│   ├── games.html            Games hub
│   ├── motionlab.html        Motion Lab: type or pick actions, build a motion sheet
│   ├── characters.html       My Characters: upload your own 3D characters
│   ├── skyranger.html        Live Mirror intro page
│   ├── storyboard.js         Storyboard engine: story parser, camera, lighting, transitions
│   ├── eyeloader.js          Eye-open intro on the landing page
│   ├── charm_motionlib.js    Motion Lab library: about 50 actions and a text parser
│   ├── charm_motion.js       Shared motion helpers
│   ├── charm_face.js         Face rig: expressions on characters
│   ├── charm_custom.js       Loader for user-uploaded characters
│   ├── feature.css           Shared styles for the feature pages
│   ├── mom_*.js              Mom's Morning Mission: game, world and core
│   ├── vehicles/             Vehicle models used by the driving game
│   ├── live.html             Live webcam mirror
│   ├── group.html            Group Live: 2-4 people, one character each
│   ├── ar.html               AR: place a character in your room
│   ├── coach.html            Fitness Coach
│   ├── selfie.html           Selfie Avatar
│   ├── mom.html              Mom's Morning Mission (driving story game)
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

### Fastest way: no install

Open the **[online demo](https://josephmorris7.github.io/CHARM/)** in Chrome or Edge on a laptop. The landing page, Live mirror and all games work there. Click **Allow** when the browser asks for the camera.

### Run the full project on your computer

Studio's video rendering only works locally, because it needs Python and Blender. Live and the games work locally even without Blender.

> Do not use GitHub's green **Download ZIP** button. It does not include the large LFS files, so the characters will not load. Use `git clone` as below.

#### Windows 10/11 (PowerShell)

```powershell
# STEP 1. Install the tools (skip any you already have; you can also download them from their websites).
#   Python 3.12 - tick "Add python.exe to PATH" if you use the website installer.
winget install --id Python.Python.3.12 -e
#   Git, and Git LFS (the characters and model files are stored with LFS).
winget install --id Git.Git -e
winget install --id GitHub.GitLFS -e
#   Blender is OPTIONAL: only needed for rendering videos in Studio.
winget install --id BlenderFoundation.Blender -e

# STEP 2. Close PowerShell and open a new one so the new tools are found.

# STEP 3. Turn on Git LFS once for your user account.
git lfs install

# STEP 4. Download the project into a new folder called CHARM.
git clone https://github.com/JosephMorris7/CHARM.git

# STEP 5. Go into that folder.
cd CHARM

# STEP 6. Run the launcher. First time it creates a virtual environment, installs the
#   packages (a few minutes), finds Blender if it is installed, and starts the server.
#   Your browser opens at http://127.0.0.1:5000
.\setup_and_run.bat
```

Next time, double-click `setup_and_run.bat` inside the CHARM folder.

#### macOS (Terminal)

```bash
# STEP 1. Install Homebrew, the macOS package manager (skip if you already have it).
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

# STEP 2. Install Python 3.12, Git and Git LFS (the characters and model files use LFS).
brew install python@3.12 git git-lfs

# STEP 3. Blender is OPTIONAL: only needed for rendering videos in Studio.
brew install --cask blender

# STEP 4. Turn on Git LFS once for your user account.
git lfs install

# STEP 5. Download the project into a new folder called CHARM.
git clone https://github.com/JosephMorris7/CHARM.git

# STEP 6. Go into that folder.
cd CHARM

# STEP 7. Run the launcher. First time it creates a virtual environment, installs the
#   packages (a few minutes), finds Blender if it is installed, and starts the server.
#   It picks a free port automatically (macOS uses port 5000 for AirPlay) and opens your browser.
bash setup_and_run.sh
```

Next time: open Terminal, `cd CHARM`, then `bash setup_and_run.sh`.

#### Linux (Ubuntu / Debian)

```bash
sudo apt update
sudo apt install -y python3 python3-venv python3-pip git git-lfs   # tools
git lfs install                                                   # enable LFS once
git clone https://github.com/JosephMorris7/CHARM.git               # download
cd CHARM
bash setup_and_run.sh                                             # setup + run
```

For Studio rendering on Linux, also install Blender (`sudo snap install blender --classic`) and run `export CHARM_BLENDER=$(which blender)` before the launcher.

#### Manual setup (if you prefer not to use the launcher)

```bash
python -m venv venv                         # create a private Python environment
source venv/bin/activate                    # Windows: venv\Scripts\activate
pip install -r requirements.txt             # install the packages
export CHARM_BLENDER="/path/to/blender"     # optional. Windows: setx CHARM_BLENDER "C:\Path\To\blender.exe"
python app.py                               # start the server, then open http://127.0.0.1:5000
```

### Troubleshooting

| Problem | Fix |
|---|---|
| "Python was not found" | Install Python 3.12 (Windows: tick **Add python.exe to PATH**), open a new terminal, run the launcher again. |
| Package install fails | Your Python is probably 3.13 or newer. Install Python 3.12, delete the `venv` folder, run the launcher again. |
| Characters do not appear or models fail to load | The LFS files are missing. Run `git lfs install` and then `git lfs pull` inside the CHARM folder. |
| Studio says Blender was not found | Install Blender, or set `CHARM_BLENDER` to the full path of the Blender program, then run again. |
| Camera does not start | Click **Allow** in the browser prompt and close other apps that use the camera. |
| Port already in use | The launcher on macOS and Linux picks a free port automatically. On Windows, close the other program using port 5000. |
| macOS says the script cannot be opened | Run it with `bash setup_and_run.sh` instead of double-clicking it. |

| Address | Page |
|---|---|
| `/` | Landing page |
| `/studio` | Studio |
| `/games` | Games hub |
| `/games/live.html` | Live mirror |
| `/games/group.html` | Group Live (2-4 people) |
| `/games/ar.html` | AR |
| `/games/coach.html` | Fitness Coach |
| `/games/selfie.html` | Selfie Avatar |
| `/games/characters.html` | My Characters (upload your own) |
| `/games/skyranger.html` | Live Mirror intro |
| `/storyboard` | Storyboard |
| `/games/motionlab.html` | Motion Lab |

The first time you open Studio, CHARM asks Blender to make a small preview of each character. That takes a little while once, then it is cached.

## Using the app

### Studio

1. **Upload or go live.** Choose a short video where the person is fully in frame. Pick how many people are in it.
2. **Choose a character.** Use the carousel, or assign a different character to each person in a multi-person clip.
3. **Render and export.** A full render can take a few minutes. The result can be previewed in the page.

### Group Live

1. Open **Live**, click **Group**, and choose 2, 3 or 4 players.
2. Pick a character for each player with the arrows, then press **Start camera**.
3. Stand side by side with your upper bodies in view. Each person drives their own character, left to right as in a mirror.
4. Use **Record** to save a take. Group mode tracks the body only (not fingers or face), and runs slower with more people.

### Live

1. Allow camera access and choose a character.
2. Stand 2 to 3 metres back so your whole body is visible, with good light.
3. Stand still for a moment to calibrate (press **C** to calibrate again).
4. Move. Use the expression boost slider if facial expressions look too subtle.
5. Switch between **Upper**, **Face** and **Full** views, turn on the rear view (**Behind**), and use **Record** to save a take.

### Storyboard

1. Open **Storyboard**, pick a story from the library or write your own, and tick the characters you want in the cast.
2. Press **Generate**. CHARM splits the story into shots and shows each one as a card.
3. On each card you can change the action, place, camera, light, transition, speed and length.
4. Press **Preview** to watch it. Switch between **3D** and **2D cartoon**, toggle **Cinema bars**, or use **Free camera** to look around while it plays.
5. Press **Download video** to save it.

#### How to write a story


Write one sentence per shot. CHARM reads keywords, so use character names and action words such as runs, jumps, fights, dances, flies.

```text
Title: Night Over the City
Scene 1: the city at night.
Wide establishing shot of the city skyline. Iron Man flies across the skyline.
Camera: low angle.
Iron Man lands on the rooftop and stares at Spider man. Close-up.
Cut to: Spider man stands up in slow motion. Low angle.
Scene 2: sunset in the desert.
Goku arrives in the desert at sunset. Crane shot.
```

- **Camera words:** wide, medium, close-up, extreme close-up, over the shoulder, top-down, high or low angle, crane, orbit, push in, pull back, dutch angle, handheld, tracking.
- **Light:** night, sunset, dawn, fog, day. A `Scene` line sets the place and light for the shots after it.
- **Transitions:** `cut to`, `fade to black`, `slow motion`, or a length such as `[5s]`.
- The parser is rule based, not an AI model, and characters can only perform motions in CHARM's library.

### Motion Lab

1. Pick a character (or several), or upload your own.
2. Press an action chip, or type one into the box, such as `walk then backflip` or `dance for 10 seconds`, then press **Send**.
3. Add actions to the **Motion sheet** to line them up, then **Play sequence**. Use **Record** to save the result.

The library has about 50 hand-built actions that work on any rigged character. It is a keyword parser, not a generative AI model, so it understands the actions in its library and their synonyms.

### My Characters

Open **My Characters**, drop in a GLB, GLTF, VRM, FBX, DAE, OBJ or a ZIP with its textures. Humanoids with a standard skeleton (Mixamo, VRM, Ready Player Me) can be driven by your body. Other models are shown as static display characters. Uploaded characters are kept only for the current browser session, and are not sent to any website. When the CHARM server is running, a temporary copy is saved there so Studio can render with it.

## The games

All games work with the keyboard, and with your body through the webcam.

| Game | What it is | Webcam |
|---|---|---|
| **Runner** | Endless 3-lane run at golden hour. Switch lanes, jump barriers, slide under bars, grab coins as it speeds up. | Lean, jump, crouch |
| **Temple Escape** | Race through a ruined jungle temple, take sharp turns, leap chasms and dodge traps while a monster hunts you. | Lean, jump, crouch |
| **Mine Rush** | Ride a runaway mine cart, switch tracks, duck beams and jump gaps with a monster behind you. | Lean, jump, crouch |
| **City** | Free-roam city with traffic and pedestrians. Missions, guns, police and a wanted system, and a mafia boss to take down. | Step, lean, arms mirror you |
| **Mom's Morning Mission** | A 3D driving story through a lively neighbourhood: pick a ride and a character, finish the shopping mission. | Keyboard / touch |
| **Live** | Not a game: a real-time mirror of your body, hands and face. | Full body |

Controls in short: arrow keys or **WASD** to move, **Space** to jump, **Down** to slide or duck. Each game shows its own help on screen.

## Character library

Ben 10 · Blade Mutant · Blue Bot · Cyber Warrior · Desert Trooper · Diamondhead · Goku · Horned Demon · Horrid Henry · Hulk · Iron Man · Kung Fu Master · Parasite · Plasma Guardian · Skeleton · Spider Man · Street Boy · White Clown

To add your own: create a folder inside `characters/` and put a rigged `.fbx`, `.glb` or `.gltf` in it. It appears in Studio, Live and the games after the next preview is built.

## Online demo vs. running locally

The [online demo](https://josephmorris7.github.io/CHARM/) runs on GitHub Pages, which can only host static files.

| Feature | Online demo | Running locally |
|---|---|---|
| Landing page | Yes | Yes |
| Live mirror | Yes | Yes |
| Games, AR, Coach, Selfie, Group Live | Yes | Yes |
| Storyboard, Motion Lab, My Characters | Yes | Yes |
| Studio: upload and render a video | **No** (needs Python and Blender) | Yes |

To refresh the online demo after changes: `python build_pages.py`, then commit and push the `docs/` folder.

## Known limitations

- Tracking accuracy depends on lighting, camera angle and how much of the body is visible. Fast hand motion and fingers hidden behind each other can still be tracked less accurately.
- Facial expressions are approximate and depend on how each character's face is built. Characters without separate eyes or mouth geometry cannot show every expression.
- Group Live tracks the body only and runs on the CPU, so it is slower with three or four people.
- Studio rendering needs a local machine with Blender and can take several minutes per clip.
- Storyboard and Motion Lab read keywords from your text. They are not generative AI models, so characters can only perform actions in CHARM's library.
- Uploaded characters last only for the current browser session.
- Some characters are third-party or based on well-known properties and are included for academic demonstration only (see below).

## Roadmap

- [ ] Side Fighter: a side-view arena fight controlled by your punches and kicks
- [ ] Shooter: aim with your hand, fire with a gesture
- [ ] Before and after demo clips on the landing page
- [ ] Vertical 9:16 export and subtitles (SRT/VTT) for Studio output
- [ ] Storyboard: voice-over, lip-sync, props and more locations
- [ ] Storyboard: use motions captured in Studio as shots
- [ ] Measured accuracy results in this README

## Credits and licences

**Code** is released under the [MIT License](LICENSE).

**Built with:** [MediaPipe](https://developers.google.com/mediapipe), [three.js](https://threejs.org/), [Blender](https://www.blender.org/), [Flask](https://flask.palletsprojects.com/), [OpenCV](https://opencv.org/) and [model-viewer](https://modelviewer.dev/).

**Characters and animations** come from [Mixamo](https://www.mixamo.com/) and other sources. They belong to their respective creators and owners, are included for academic demonstration only, and are **not** covered by the MIT License. Some character folders carry the model author's name in the file name, for example the Vanguard (T. Choonyung) and Ely (K. Atienza) models. If you are a rights holder and want a model removed, please open an issue.

---

<div align="center">

**CHARM** · Batch 13B · MVGR College of Engineering

</div>
