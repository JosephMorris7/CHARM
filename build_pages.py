"""
build_pages.py - builds a static copy of CHARM into the docs/ folder so it can be
hosted for free on GitHub Pages.

Run from the CHARM project folder (the one with app.py):
    python build_pages.py

What it does
  * docs/index.html      <- charm-website-v2.html (landing page)
  * docs/studio.html     <- studio.html  (shows a "needs the local server" banner)
  * docs/games/...       <- the games folder (Live, Runner, City, Temple Escape, Mine Rush)
  * docs/outputs/*.glb   <- the character previews the games and Studio need
  * docs/api/characters.json <- static replacement for the Flask /api/characters endpoint
  * rewrites every absolute link (/games, /studio, /api/characters, /outputs/...) so it
    works under https://<user>.github.io/<repo>/

Edit REPO below if your repository has a different name.
"""
import json, os, re, shutil, sys
from urllib.parse import quote

REPO = "CHARM"                 # GitHub repository name  -> site lives at /CHARM/
BASE = "/" + REPO

# Characters you do NOT want on the public website (folder names inside characters/).
# Example: EXCLUDE = ["Spider man", "Iron Man", "Hulk"]
EXCLUDE = []

ROOT = os.path.dirname(os.path.abspath(__file__))
DOCS = os.path.join(ROOT, "docs")
CHARS = os.path.join(ROOT, "characters")
OUTS = os.path.join(ROOT, "outputs")


def die(msg):
    print("ERROR:", msg)
    sys.exit(1)


for need in ("charm-website-v2.html", "studio.html", "games"):
    if not os.path.exists(os.path.join(ROOT, need)):
        die(f"'{need}' not found next to build_pages.py - run it from the CHARM folder.")

# ---------- fresh docs folder
def _force(func, path, exc):
    # Windows/OneDrive sometimes locks a folder: clear read-only flags, otherwise carry on
    import stat
    try:
        os.chmod(path, stat.S_IWRITE)
        func(path)
    except Exception:
        pass


if os.path.isdir(DOCS):
    shutil.rmtree(DOCS, onerror=_force)       # a locked, empty folder may survive - that is fine
os.makedirs(os.path.join(DOCS, "outputs"), exist_ok=True)
os.makedirs(os.path.join(DOCS, "api"), exist_ok=True)
open(os.path.join(DOCS, ".nojekyll"), "w").close()

# ---------- copy pages
shutil.copy(os.path.join(ROOT, "charm-website-v2.html"), os.path.join(DOCS, "index.html"))
shutil.copy(os.path.join(ROOT, "studio.html"), os.path.join(DOCS, "studio.html"))
if os.path.exists(os.path.join(ROOT, "storyboard.html")):
    shutil.copy(os.path.join(ROOT, "storyboard.html"), os.path.join(DOCS, "storyboard.html"))
for _extra in ("404.html", "og-image.png"):                       # optional polish files
    if os.path.exists(os.path.join(ROOT, _extra)):
        shutil.copy(os.path.join(ROOT, _extra), os.path.join(DOCS, _extra))
SKIP_EXT = (".bak", ".bak2", ".bak3", ".bak4")
shutil.copytree(
    os.path.join(ROOT, "games"), os.path.join(DOCS, "games"),
    ignore=shutil.ignore_patterns("test", "__pycache__", "*.bak*", "*_old.js", "*.pyc", "thumbs_unused"),
    dirs_exist_ok=True,
)

# ---------- characters list + previews
chars = []
missing = []
if os.path.isdir(CHARS):
    for folder in sorted(os.listdir(CHARS)):
        fp = os.path.join(CHARS, folder)
        if not os.path.isdir(fp):
            continue
        if folder in EXCLUDE:
            continue
        has_model = any(f.lower().endswith((".fbx", ".glb", ".gltf")) for f in os.listdir(fp))
        if not has_model:
            continue
        prev = os.path.join(OUTS, f"preview_{folder}.glb")
        if not os.path.exists(prev):
            missing.append(folder)
            continue
        shutil.copy(prev, os.path.join(DOCS, "outputs", os.path.basename(prev)))
        chars.append({
            "id": folder,
            "name": folder.replace("_", " ").title(),
            "file": "",
            "preview_glb": f"{BASE}/outputs/" + quote(f"preview_{folder}.glb"),
        })
if missing:
    print("WARNING: no preview .glb for:", ", ".join(missing))
    print("         Start the app once (python app.py), open http://127.0.0.1:5000/studio so the")
    print("         previews are generated, then run this script again.")
with open(os.path.join(DOCS, "api", "characters.json"), "w", encoding="utf-8") as f:
    json.dump(chars, f, indent=1)

# ---------- rewrite absolute URLs
HOME = re.compile(r'''(href=["'])/(["'])''')
PATHS = re.compile(
    r'''(["'`])(/(?:games(?:/[^"'`\s<>]*)?|studio|storyboard|api/characters|outputs/[^"'`\s<>]*))(?=["'`])'''
)


def fix_path(p):
    if p == "/games":
        return BASE + "/games/games.html"
    if p == "/studio":
        return BASE + "/studio.html"
    if p == "/storyboard":
        return BASE + "/storyboard.html"
    if p == "/api/characters":
        return BASE + "/api/characters.json"
    return BASE + p                      # /games/x.html, /outputs/x.glb


BANNER = """
<div id="pages-note" style="position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:9999;max-width:min(680px,92vw);
background:rgba(20,23,30,.92);color:#F4F1E8;border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:14px 18px;
font:500 13.5px/1.5 Inter,system-ui,sans-serif;box-shadow:0 20px 50px rgba(0,0,0,.4);backdrop-filter:blur(12px)">
<b>Online demo.</b> Rendering a video needs the CHARM server with Blender, so Studio's Render only works when you run
<code>python app.py</code> locally. <a href="__BASE__/games/live.html" style="color:#75C5DE">Try Live</a> or
<a href="__BASE__/games/games.html" style="color:#75C5DE">play the games</a> here.
<button onclick="this.parentNode.remove()" style="margin-left:10px;background:none;border:0;color:#9A9590;cursor:pointer;font-size:16px">&times;</button></div>
"""


def process(path, add_banner=False):
    with open(path, "r", encoding="utf-8") as f:
        s = f.read()
    s = HOME.sub(lambda m: f"{m.group(1)}{BASE}/{m.group(2)}", s)
    s = PATHS.sub(lambda m: m.group(1) + fix_path(m.group(2)), s)
    if add_banner:
        s = s.replace("</body>", BANNER.replace("__BASE__", BASE) + "</body>", 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(s)


for dirpath, _, files in os.walk(DOCS):
    for name in files:
        if name.endswith((".html", ".js")):
            p = os.path.join(dirpath, name)
            process(p, add_banner=(p == os.path.join(DOCS, "studio.html")))

total = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(DOCS) for f in fs)
print(f"Done. {len(chars)} characters, docs/ is {total/1e6:.0f} MB.")
print(f"After publishing, the site will be at: https://<your-username>.github.io/{REPO}/")
