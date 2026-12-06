"""fix_dock.py - rebuilds the floating bar on the CHARM home page:
Studio, Live, Games, Storyboard, with a glass look. Safe to run twice."""
import os, re
R = os.path.dirname(os.path.abspath(__file__)); p = os.path.join(R, "charm-website-v2.html")
s = open(p, encoding="utf-8").read()
NEW = '''<!-- charm-dock: appears after scrolling past the hero (glass) -->
<style>
#charm-dock{position:fixed;left:50%;bottom:22px;transform:translate(-50%,30px);z-index:60;display:flex;gap:2px;padding:6px;border-radius:9999px;
  background:linear-gradient(180deg,rgba(255,255,255,.16),rgba(255,255,255,.06));
  -webkit-backdrop-filter:blur(22px) saturate(1.7);backdrop-filter:blur(22px) saturate(1.7);
  border:1px solid rgba(255,255,255,.22);
  box-shadow:0 18px 50px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.35),inset 0 -1px 0 rgba(255,255,255,.06);
  opacity:0;pointer-events:none;transition:opacity .35s ease,transform .35s ease}
#charm-dock.show{opacity:1;pointer-events:auto;transform:translate(-50%,0)}
#charm-dock a{position:relative;display:flex;align-items:center;gap:8px;height:42px;padding:0 18px;border-radius:9999px;text-decoration:none;color:#f4f1e8;
  font:600 14px 'Inter',system-ui,sans-serif;letter-spacing:.01em;white-space:nowrap;transition:background .25s ease,color .25s ease,box-shadow .25s ease}
#charm-dock a span{font-size:15px;filter:saturate(.9)}
#charm-dock a:hover{background:rgba(255,255,255,.16);box-shadow:inset 0 1px 0 rgba(255,255,255,.3)}
#charm-dock a:active{transform:scale(.97)}
html[data-theme="light"] #charm-dock{background:linear-gradient(180deg,rgba(255,255,255,.7),rgba(255,255,255,.38));border-color:rgba(0,0,0,.08);
  box-shadow:0 18px 50px rgba(0,0,0,.18),inset 0 1px 0 rgba(255,255,255,.9)}
html[data-theme="light"] #charm-dock a{color:#111}
html[data-theme="light"] #charm-dock a:hover{background:rgba(0,0,0,.07);box-shadow:none}
@media(max-width:520px){#charm-dock{bottom:76px;max-width:calc(100vw - 20px)}#charm-dock a{padding:0 11px;font-size:12.5px;height:40px;gap:5px}#charm-dock a span{font-size:13px}}
@media(max-width:360px){#charm-dock a{padding:0 8px;font-size:11.5px}}
</style>
<div id="charm-dock"><a href="/studio"><span>🎞️</span>Studio</a><a href="/games/live.html"><span>📷</span>Live</a><a href="/games"><span>🎮</span>Games</a><a href="/storyboard"><span>🎬</span>Storyboard</a></div>'''
pat = re.compile(r'<!-- charm-dock[^\n]*\n<style>.*?</style>\s*<div id="charm-dock">.*?</div>', re.S)
if not pat.search(s): print("floating bar not found - run fix_nav.py first"); raise SystemExit
s2 = pat.sub(lambda m: NEW, s, count=1)
if s2 == s: print("already done"); raise SystemExit
open(p, "w", encoding="utf-8").write(s2); print("done: floating bar is now Studio, Live, Games, Storyboard with the glass look")
