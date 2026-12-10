"""add_motionlab.py - adds Motion Lab to the CHARM home page menu and dock. Safe to run twice."""
import io
P = "charm-website-v2.html"
s = io.open(P, encoding="utf-8").read()
if "motionlab" in s:
    print("Already added."); raise SystemExit
n = 0
a = '<a href="/storyboard"><i>06</i><span>Storyboard</span><em>↗</em></a>'
if a in s: s = s.replace(a, a + '\n    <a href="/games/motionlab.html"><i>07</i><span>Motion Lab</span><em>↗</em></a>', 1); n += 1
b = '<a href="/games">🎮 Games</a></div>'
if b in s: s = s.replace(b, '<a href="/games">🎮 Games</a><a href="/games/motionlab.html">💃 Motion Lab</a></div>', 1); n += 1
io.open(P, "w", encoding="utf-8", newline="").write(s)
print("Added %d link(s) to %s" % (n, P))
