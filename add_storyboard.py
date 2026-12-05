"""add_storyboard.py - makes Storyboard its own CHARM section (like Studio and Games).
Run once from the CHARM folder:   python add_storyboard.py
Safe to run twice. It edits: app.py, build_pages.py, charm-website-v2.html, studio.html, games/games.html"""
import os, re, sys
R = os.path.dirname(os.path.abspath(__file__))
def edit(name, pairs, marker):
    p = os.path.join(R, name)
    if not os.path.exists(p): print("SKIP (not found):", name); return
    s = open(p, encoding="utf-8").read()
    if marker in s: print("already done:", name); return
    n = 0
    for old, new in pairs:
        if old in s: s = s.replace(old, new, 1); n += 1
        else: print("  warning: could not find a spot in", name, "->", old[:50].replace("\n"," "))
    open(p, "w", encoding="utf-8").write(s); print("updated:", name, f"({n}/{len(pairs)} changes)")

edit("app.py", [
 ('STUDIO_FILE = os.path.join(BASE_DIR, "studio.html")', 'STUDIO_FILE = os.path.join(BASE_DIR, "studio.html")\nSTORYBOARD_FILE = os.path.join(BASE_DIR, "storyboard.html")'),
 ('@app.route("/api/characters")', '@app.route("/storyboard")\ndef storyboard():\n    if os.path.exists(STORYBOARD_FILE):\n        return send_file(STORYBOARD_FILE)\n    return "<h2>CHARM backend is running.</h2><p>Copy storyboard.html next to app.py and refresh.</p>"\n\n\n@app.route("/api/characters")'),
], "STORYBOARD_FILE")

edit("build_pages.py", [
 ('shutil.copy(os.path.join(ROOT, "studio.html"), os.path.join(DOCS, "studio.html"))', 'shutil.copy(os.path.join(ROOT, "studio.html"), os.path.join(DOCS, "studio.html"))\nif os.path.exists(os.path.join(ROOT, "storyboard.html")):\n    shutil.copy(os.path.join(ROOT, "storyboard.html"), os.path.join(DOCS, "storyboard.html"))'),
 ('(?:games(?:/[^"\'`\\s<>]*)?|studio|api/characters', '(?:games(?:/[^"\'`\\s<>]*)?|studio|storyboard|api/characters'),
 ('    if p == "/studio":\n        return BASE + "/studio.html"', '    if p == "/studio":\n        return BASE + "/studio.html"\n    if p == "/storyboard":\n        return BASE + "/storyboard.html"'),
], "storyboard.html")

edit("charm-website-v2.html", [
 ('<a class="games-pill" href="/games">🎮 Games</a>', '<a class="games-pill" href="/storyboard">🎬 Storyboard</a>\n    <a class="games-pill" href="/games">🎮 Games</a>'),
 ('<a href="/games"><i>05</i><span>Games</span><em>↗</em></a>', '<a href="/games"><i>05</i><span>Games</span><em>↗</em></a>\n    <a href="/storyboard"><i>06</i><span>Storyboard</span><em>↗</em></a>'),
 ('.exp{ display:grid; grid-template-columns:repeat(3,1fr); gap:22px; }', '.exp{ display:grid; grid-template-columns:repeat(4,1fr); gap:18px; }\n.a4{ background:radial-gradient(circle at 25% 28%,#75c5de,transparent 52%),radial-gradient(circle at 85% 80%,#c96ad8,transparent 55%),#10151f; }'),
 ('<span class="exp-go">Enter Games <i>↗</i></span></div></a>', '<span class="exp-go">Enter Games <i>↗</i></span></div></a>\n      <a class="exp-card spot" href="/storyboard"><div class="exp-art a4"></div><div class="exp-b"><span class="exp-k">Storyboard</span><h3>Write the story</h3><p>No motion to perform? Type a story, pick characters, and CHARM animates it in 3D or 2D.</p><span class="exp-go">Open Storyboard <i>↗</i></span></div></a>'),
 ('<a class="pbtn ghost" href="/games">Play the games</a>', '<a class="pbtn ghost" href="/games">Play the games</a><a class="pbtn ghost" href="/storyboard">Try Storyboard</a>'),
], "/storyboard")

edit("studio.html", [
 ('<a href="/games">Games</a><a class="cta"', '<a href="/games">Games</a><a href="/storyboard">Storyboard</a><a class="cta"'),
], "/storyboard")

p = os.path.join(R, "games", "games.html")
if os.path.exists(p):
    s = open(p, encoding="utf-8").read(); ch = False
    m = re.search(r'\s*<article class="card spot g-sb">.*?</article>\n?', s, re.S)
    if m: s = s.replace(m.group(0), "\n", 1); ch = True      # Storyboard is not a game any more
    if 'href="/storyboard"' not in s:
        s = s.replace('<a class="pill hide-m" href="/studio">Studio</a>', '<a class="pill hide-m" href="/studio">Studio</a><a class="pill hide-m" href="/storyboard">Storyboard</a>', 1); ch = True
    open(p, "w", encoding="utf-8").write(s); print("updated: games/games.html" if ch else "already done: games/games.html")
old = os.path.join(R, "games", "storyboard.html")
if os.path.exists(old): os.remove(old); print("removed old games/storyboard.html (it now lives next to app.py)")
print("\nDone. Now run:  python build_pages.py")
