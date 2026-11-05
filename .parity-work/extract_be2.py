import re, os
root = 'src'
paths = set()
meth = re.compile(r'''\.(get|post|put|patch|delete|head|options|all)\s*(?:<.*?>)?\s*\(\s*['"`]([^'"`\n]+)['"`]''', re.S)
urlm = re.compile(r'''url\s*:\s*['"`](/[^'"`\n]+)['"`]''')
for dp, dn, fn in os.walk(root):
    for f in fn:
        if not f.endswith('.ts'): continue
        if '.test.' in f: continue
        p = os.path.join(dp, f)
        try:
            txt = open(p, encoding='utf-8', errors='replace').read()
        except Exception:
            continue
        for m in meth.finditer(txt):
            paths.add(m.group(2))
        for m in urlm.finditer(txt):
            paths.add(m.group(1))
out = sorted(paths)
for s in out:
    print(s)
