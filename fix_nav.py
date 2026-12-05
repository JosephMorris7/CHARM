"""fix_nav.py - removes the Games/Storyboard buttons from the top bar of the CHARM home page and
adds a floating bar that appears only after the visitor scrolls down. Safe to run twice."""
import os, re
R = os.path.dirname(os.path.abspath(__file__)); p = os.path.join(R, "charm-website-v2.html")
s = open(p, encoding="utf-8").read()
if "charm-dock" in s: print("already done"); raise SystemExit
s, n = re.subn(r'\s*<a class="games-pill" href="/(?:games|storyboard)">[^<]*</a>', "", s)
DOCK = '''
<!-- charm-dock: appears after scrolling past the hero -->
<style>
#charm-dock{position:fixed;left:50%;bottom:22px;transform:translate(-50%,30px);z-index:60;display:flex;gap:8px;padding:8px;border-radius:9999px;
  background:var(--burger-bg);box-shadow:0 14px 40px rgba(0,0,0,.35);opacity:0;pointer-events:none;transition:opacity .35s ease,transform .35s ease}
#charm-dock.show{opacity:1;pointer-events:auto;transform:translate(-50%,0)}
#charm-dock a{display:flex;align-items:center;gap:8px;height:44px;padding:0 20px;border-radius:9999px;text-decoration:none;color:var(--burger-bar);
  font:600 14px 'Inter',system-ui,sans-serif;white-space:nowrap;transition:background .25s ease,color .25s ease}
#charm-dock a:hover{background:var(--burger-bg-hover);color:var(--burger-bar-hover)}
@media(max-width:520px){#charm-dock{bottom:14px}#charm-dock a{padding:0 14px;font-size:13px}}
</style>
<div id="charm-dock"><a href="/storyboard">🎬 Storyboard</a><a href="/games">🎮 Games</a></div>
<script>
(function(){var d=document.getElementById('charm-dock');function f(){d.classList.toggle('show',window.scrollY>window.innerHeight*0.9)}
addEventListener('scroll',f,{passive:true});f();})();
</script>
'''
s = s.replace("</body>", DOCK + "</body>", 1)
open(p, "w", encoding="utf-8").write(s); print(f"updated: removed {n} top-bar button(s), added the scroll bar")
