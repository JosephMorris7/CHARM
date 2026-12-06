"""add_live_dock.py - adds a Live button next to Storyboard and Games in the floating bar of the CHARM home page.
Safe to run twice."""
import os, re
R = os.path.dirname(os.path.abspath(__file__)); p = os.path.join(R, "charm-website-v2.html")
s = open(p, encoding="utf-8").read()
if "/games/live.html\">📷 Live" in s: print("already done"); raise SystemExit
new = '<div id="charm-dock"><a href="/storyboard">🎬 Storyboard</a><a href="/games/live.html">📷 Live</a><a href="/games">🎮 Games</a></div>'
s2, n = re.subn(r'<div id="charm-dock">.*?</div>', new, s, count=1, flags=re.S)
if not n: print("floating bar not found - run fix_nav.py first"); raise SystemExit
open(p, "w", encoding="utf-8").write(s2); print("done: Live added to the floating bar")
