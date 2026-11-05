import re

W = r'C:\Users\User\Desktop\thryftverse-upgrade\.parity-work'
be = set()
for line in open(W + r'\be-routes.txt', encoding='utf-8', errors='replace'):
    s = line.strip()
    if not s or s.startswith('${') or '::' in s: continue
    if not s.startswith('/'): continue
    be.add(s)

def clean_web(path):
    """Return normalized tuple of segments. encodeURIComponent(...) -> {}, other ${...} truncates."""
    out = []
    i = 0
    cur = ''
    while i < len(path):
        if path.startswith('${', i):
            if path.startswith('${encodeURIComponent', i):
                # find matching close paren then }
                j = path.find(')', i)
                k = path.find('}', j if j != -1 else i)
                cur += '{}'
                i = (k + 1) if k != -1 else len(path)
                continue
            else:
                # query suffix or conditional — truncate here
                break
        ch = path[i]
        if ch == '?':
            break
        cur += ch
        i += 1
    # also handle literal :param style (none expected)
    for seg in cur.split('/'):
        if seg == '': continue
        if seg == '{}' or seg.startswith(':'): out.append('{}')
        else: out.append(seg)
    return tuple(out)

def norm_be(path):
    path = path.split('?')[0]
    segs = []
    for seg in path.split('/'):
        if seg == '': continue
        if seg.startswith(':'): segs.append('{}')
        else: segs.append(seg)
    return tuple(segs)

be_norm = {}
for r in be:
    be_norm.setdefault(norm_be(r), []).append(r)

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
seen = set()
for line in open(W + r'\web-api-calls.txt', encoding='utf-8', errors='replace'):
    line = line.rstrip('\n')
    if '\t' not in line: continue
    path, loc = line.split('\t', 1)
    if 'parity-tests' in loc: continue
    if path in ('/', ''): continue
    w = clean_web(path)
    if not w: continue
    key = '/'.join(w)
    if key in seen: continue
    seen.add(key)
    if w in be_norm or web_match(w):
        hits += 1
    else:
        misses.append((path, loc, '/'.join(w)))

print(f"HITS: {hits}  MISSES: {len(misses)}")
for p, l, n in misses:
    print(f"MISS {n}\t(raw: {p})\t<- {l}")
