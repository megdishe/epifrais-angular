# Génère les variables de thème (violet clair / violet sombre) à partir des couleurs du CSS d'origine.
import re, colorsys, sys
src = open("src/styles.css").read()
if "/* THEME-VARS */" in src:
    sys.exit("déjà converti")
rx = re.compile(r"#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b")
def parse(h):
    if len(h) == 3: h = "".join(c*2 for c in h)
    r, g, b = (int(h[i:i+2], 16)/255 for i in (0, 2, 4))
    a = int(h[6:8], 16)/255 if len(h) == 8 else None
    return r, g, b, a
def hls(h):
    r, g, b, a = parse(h); H, L, S = colorsys.rgb_to_hls(r, g, b); return H*360, L, S, a
def hexo(H, L, S, a):
    r, g, b = colorsys.hls_to_rgb((H % 360)/360, min(max(L,0),1), min(max(S,0),1))
    s = "#%02x%02x%02x" % (round(r*255), round(g*255), round(b*255))
    return s + ("%02x" % round(a*255) if a is not None else "")
def kind(H, L, S):
    if S < .12 or L > .955: return "neutral"
    if H < 22 or H > 340: return "red"
    if 28 <= H <= 58 and S > .3 and L < .62: return "amber"
    if 68 <= H <= 108 and S > .45 and L > .55: return "accent"
    return "green"
def light(h):
    H, L, S, a = hls(h); k = kind(H, L, S)
    if k in ("red", "amber"): return hexo(H, L, S, a)
    if k == "accent": return hexo(280, L, max(S, .8)*.9, a)
    if k == "neutral": return hexo(268, L, .62 if L > .93 else (.35 if L > .8 else .12), a)
    return hexo(268, L, min(max(S*.9, .22), .6), a)
def dark(h):
    H, L, S, a = hls(h); k = kind(H, L, S)
    L2 = .075 + (1-L)*.85
    if k in ("red", "amber"): return hexo(H, L2, S*.9, a)
    if k == "accent": return hexo(280, L2, max(S,.7)*.8, a)
    if k == "neutral": return hexo(268, L2, .28 if L2 < .3 else .18, a)
    return hexo(268, L2, min(max(S*.9,.22),.55), a)
cols = []
def rep(m):
    c = m.group(0).lower()
    if c not in cols: cols.append(c)
    return "var(--c%d)" % cols.index(c)
out = rx.sub(rep, src)
def block(fn):
    return "\n".join("  --c%d: %s;" % (i, fn(c[1:])) for i, c in enumerate(cols))
vars_ = f"""/* THEME-VARS */
:root {{
  color-scheme: light;
{block(light)}
}}
:root[data-theme="dark"] {{
  color-scheme: dark;
{block(dark)}
}}
@media (prefers-color-scheme: dark) {{
  :root:not([data-theme="light"]) {{
    color-scheme: dark;
{block(dark)}
  }}
}}
"""
open("src/styles.css", "w").write(vars_ + out)
print(len(cols), "couleurs")
