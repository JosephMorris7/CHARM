"""add_motionlab_card.py - adds a Motion Lab card to the "Try it" section of the home page (5 cards). Safe to run twice."""
import io, re
P = "charm-website-v2.html"
s = io.open(P, encoding="utf-8").read()
if 'class="exp-art a5"' in s:
    print("Motion Lab card is already there."); raise SystemExit
card = ('      <a class="exp-card spot" href="/games/motionlab.html"><div class="exp-art a5"></div><div class="exp-b"><span class="exp-k">Motion Lab</span>'
        '<h3>Type a move</h3><p>Pick an action or type it, like &ldquo;walk then backflip&rdquo;, and your characters perform it. One or many at once.</p>'
        '<span class="exp-go">Open Motion Lab <i>&#8599;</i></span></div></a>\n')
m = re.search(r'(<a class="exp-card spot" href="/storyboard">.*?</a>\n)', s, re.S)
if not m: print("Could not find the Storyboard card - nothing changed."); raise SystemExit
s = s.replace(m.group(1), m.group(1) + card, 1)
old = ".exp{ display:grid; grid-template-columns:repeat(4,1fr); gap:18px; }"
new = (".exp{ display:grid; grid-template-columns:repeat(3,1fr); gap:18px; }\n"
       "@media(min-width:1400px){ .exp{ grid-template-columns:repeat(5,1fr); } }\n"
       ".a5{ background:radial-gradient(circle at 70% 28%,#75c5de,transparent 50%),radial-gradient(circle at 18% 82%,#2c4bd6,transparent 58%),#0c1220; }")
if old in s: s = s.replace(old, new, 1)
else: print("Grid CSS not found; card added but layout may wrap.")
s = s.replace("Three ways to bring a character to life.", "Five ways to bring a character to life.")
io.open(P, "w", encoding="utf-8", newline="").write(s)
print("Motion Lab card added.")
