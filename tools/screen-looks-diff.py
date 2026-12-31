# Compares two files from `LOOKS=1 python3 tools/screen-snapshots.py`: says which
# elements moved, changed size or look different, and in which property.
import json, sys, collections
a, b = json.load(open(sys.argv[1])), json.load(open(sys.argv[2]))
props = open(__file__.replace('screen-looks-diff', 'screen-snapshots')).read().split('const P = [')[1].split(']')[0]
P = ['tag', 'id', 'x', 'y', 'w', 'h'] + [p.strip().strip("'") for p in props.replace('\n', '').split(',')]
bad, kinds, example = 0, collections.Counter(), {}
for k in sorted(set(a) | set(b)):
    x, y = a.get(k, '').split('\n'), b.get(k, '').split('\n')
    if x == y: continue
    bad += 1
    if len(x) != len(y): kinds['number of elements'] += 1; example.setdefault('number of elements', (k, len(x), len(y))); continue
    for n, (l, m) in enumerate(zip(x, y)):
        if l == m: continue
        for i, (p, q) in enumerate(zip(l.split('|'), m.split('|'))):
            if p != q: kinds[P[i] if i < len(P) else i] += 1; example.setdefault(P[i], (k, n, l.split('|')[:6], p, q))
print(bad, 'of', len(set(a) | set(b)), 'views differ')
for p, n in kinds.most_common(20): print(' ', p, n, example[p])
