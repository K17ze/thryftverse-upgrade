import re

W = r'C:\Users\User\Desktop\thryftverse-upgrade\.parity-work'
be = set()
for line in open(W + r'\be-routes.txt', encoding='utf-8', errors='replace'):
    s = line.strip()
    if not s or s.startswith('${') or '::' in s: continue
    if not s.startswith('/'): continue
    be.add(s)

def norm(path):
    path = path.split('?')[0]
    # strip trailing template fragments
    segs = []
    for seg in path.split('/'):
        if seg == '': continue
        if '${' in seg or seg.startswith(':'): segs.append('{}')
        else: segs.append(seg)
    return tuple(segs)

be_norm = {}
for r in be:
    be_norm.setdefault(norm(r), []).append(r)

def web_match(w):
    pat = []
    for s in w:
        pat.append('[^/]+' if s == '{}' else re.escape(s))
    rx = re.compile('^' + '/'.join(pat) + '$')
    for bn in be_norm:
        cand = '/' + '/'.join(bn)
        if rx.match(cand):
            return cand
    return None

misses = []
hits = 0
for line in open(W + r'\web-api-calls.txt', encoding='utf-8', errors='replace'):
    line = line.rstrip('\n')
    if '\t' not in line: continue
    path, loc = line.split('\t', 1)
    if 'parity-tests' in loc: continue
    if path in ('/', ''): continue
    w = norm(path)
    if w in be_norm or web_match(w):
        hits += 1
    else:
        misses.append((path, loc))

print(f"HITS: {hits}  MISSES: {len(misses)}")
for p, l in misses:
    print(f"MISS {p}   <- {l}")
