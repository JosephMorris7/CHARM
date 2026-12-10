"""fix_dock_icons.py - replaces the emoji in the home-page dock with clean line icons and adds Motion Lab. Safe to run twice."""
import io, re
P = "charm-website-v2.html"
s = io.open(P, encoding="utf-8").read()
ic = lambda body: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">%s</svg>' % body
ICONS = {
  "studio": ic('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4M3 12h4M3 16h4M17 8h4M17 12h4M17 16h4"/>'),
  "live": ic('<path d="m22 8-6 4 6 4V8Z"/><rect x="2" y="6" width="14" height="12" rx="2"/>'),
  "story": ic('<rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="4" width="8" height="7" rx="1.5"/><rect x="3" y="13" width="8" height="7" rx="1.5"/><rect x="13" y="13" width="8" height="7" rx="1.5"/>'),
  "games": ic('<path d="M6 12h4M8 10v4"/><circle cx="15.5" cy="11" r=".9"/><circle cx="17.5" cy="13" r=".9"/><path d="M17.3 5H6.7a4 4 0 0 0-3.9 3.2l-1.3 6.3A3 3 0 0 0 4.5 18c1 0 1.9-.5 2.4-1.3L8 15h8l1.1 1.7c.5.8 1.4 1.3 2.4 1.3a3 3 0 0 0 3-3.5l-1.3-6.3A4 4 0 0 0 17.3 5Z"/>'),
  "motion": ic('<circle cx="12" cy="5" r="1.7"/><path d="m9 21 3-6 3 6M6 8.5l6 2 6-2M12 10.5V15"/>'),
}
dock = ('<div id="charm-dock">'
  '<a href="/studio" aria-label="Studio" title="Studio">%(studio)s<span>Studio</span></a><a href="/games/live.html" aria-label="Live" title="Live">%(live)s<span>Live</span></a>'
  '<a href="/storyboard" aria-label="Storyboard" title="Storyboard">%(story)s<span>Storyboard</span></a><a href="/games" aria-label="Games" title="Games">%(games)s<span>Games</span></a>'
  '<a href="/games/motionlab.html" aria-label="Motion Lab" title="Motion Lab">%(motion)s<span>Motion Lab</span></a></div>') % ICONS
s, n = re.subn(r'<div id="charm-dock">.*?</div>', lambda m: dock, s, count=1, flags=re.S)
css = "#charm-dock svg{width:18px;height:18px;flex:none}\n@media(max-width:520px){#charm-dock a{padding:0 14px}#charm-dock a span{display:none}#charm-dock svg{width:21px;height:21px}}"
if css not in s: s = s.replace("#charm-dock a:hover{", css + "\n#charm-dock a:hover{", 1)
# menu entry (once)
a = '<a href="/storyboard"><i>06</i><span>Storyboard</span><em>↗</em></a>'
if "motionlab" not in s.split('<div id="charm-dock">')[0] and a in s:
    s = s.replace(a, a + '\n    <a href="/games/motionlab.html"><i>07</i><span>Motion Lab</span><em>↗</em></a>', 1)
io.open(P, "w", encoding="utf-8", newline="").write(s)
print("Dock updated" if n else "Dock not found - nothing changed")
