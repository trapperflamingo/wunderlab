# Compares two snapshot files from screen-snapshots.py. Spacing between tags is
# ignored for markup, and so are row keys (data-key); visible text must match exactly.
import json, sys, difflib
import re
a, b = json.load(open(sys.argv[1])), json.load(open(sys.argv[2]))
KEYS = re.compile(r'\s+data-key="[^"]*"')
ws = lambda s: re.sub(r'class="([^"]*?)\s+"', r'class="\1"', re.sub(r'class="\s+', 'class="', re.sub(r'\s*([<>])\s*', r'\1', re.sub(r'\s+', ' ', KEYS.sub('', s or '')))))
wsonly = [k for k in set(a) | set(b) if a.get(k) != b.get(k) and ws(a.get(k)) == ws(b.get(k))]
print(len(wsonly), 'differ only in spacing next to tags')
bad = 0
for k in sorted(set(a) | set(b)):
    if (a.get(k) != b.get(k)) if k.endswith('#text') else (ws(a.get(k)) != ws(b.get(k))):
        bad += 1
        if bad <= int(sys.argv[3] if len(sys.argv) > 3 else 6):
            print('==', k)
            x, y = ws(a.get(k)).replace('><', '>\n<').split('\n'), ws(b.get(k)).replace('><', '>\n<').split('\n')
            for l in list(difflib.unified_diff(x, y, lineterm='', n=0))[2:14]: print('  ', l[:220])
print(bad, 'of', len(set(a) | set(b)), 'differ')
