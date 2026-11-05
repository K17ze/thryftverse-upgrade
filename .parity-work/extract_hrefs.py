import re, os
root = 'src'
hrefs = {}
pat = re.compile(r'''href\s*=\s*[`'"]([^`'"$]+)[`'"]|router\.push\(\s*[`'"]([^`'"$]+)[`'"]|redirect\(\s*[`'"]([^`'"$]+)[`'"]''')
for dp, dn, fn in os.walk(root):
    for f in fn:
        if not f.endswith(('.ts', '.tsx')): continue
        p = os.path.join(dp, f)
        try: txt = open(p, encoding='utf-8', errors='replace').read()
        except Exception: continue
        for m in pat.finditer(txt):
            s = m.group(1) or m.group(2) or m.group(3)
            if not s or not s.startswith('/') or s.startswith('//'): continue
            line = txt.count('\n', 0, m.start()) + 1
            hrefs.setdefault(s.split('?')[0].split('#')[0].rstrip('/') or '/', []).append(f"{p}:{line}")
for k in sorted(hrefs):
    print(f"{k}\t{hrefs[k][0]}")
