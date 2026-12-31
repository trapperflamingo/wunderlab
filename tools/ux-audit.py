# Checks every screen and window of a built app (dist/) against the Material 3
# review's measurable rules, on a phone (touch) and a computer, with the demo lab:
#   - text under 12 px
#   - touch targets under 48 x 48 (phone only)
#   - text contrast under 4.5:1 (3:1 for large text), against the colour behind it
#   python3 tools/ux-audit.py report.json [dist folder]
# Needs Python Playwright; set CHROMIUM_PATH to a Chromium binary.
import asyncio, json, os, pathlib, re, sys
from collections import Counter
from playwright.async_api import async_playwright

DIST = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else 'dist').resolve()
VIEWS = ['today', 'dashboard', 'genealogy', 'cultures', 'recipes', 'inventory', 'notes', 'gallery', 'tasks', 'log', 'settings']
SAFE = re.compile(r'^(open-(?!more-sheet|sidebar)[a-z-]+|edit-harvest|repeat-batch|culture-start-batch|culture-transfer|log-pick|log-open|select-inspector-batch)$')


async def route(r):
    u = r.request.url.split('http://app.test/')[1] or 'index.html'
    f = DIST / u.split('?')[0]
    if not f.exists():
        return await r.fulfill(status=404, body='')
    await r.fulfill(body=f.read_bytes(), content_type={'.html': 'text/html', '.css': 'text/css'}.get(f.suffix, 'text/javascript'))


MEASURE = '\n'.join(l for l in (pathlib.Path(__file__).parent / 'ux-measure.js').read_text().splitlines() if not l.startswith('//')).rstrip().rstrip(';')


async def main(out):
    report = {}
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None)
        for dev, vp in [('phone', {'width': 390, 'height': 844}), ('desk', {'width': 1280, 'height': 800})]:
            ctx = await b.new_context(viewport=vp, has_touch=dev == 'phone', is_mobile=dev == 'phone', timezone_id='America/New_York', locale='en-US')
            await ctx.route('http://app.test/**', route)
            pg = await ctx.new_page()
            await pg.clock.set_fixed_time('2026-12-26T15:00:00')
            await pg.goto('http://app.test/index.html')
            await pg.wait_for_timeout(800)

            async def js_click(sel):
                await pg.evaluate("(s)=>document.querySelector(s)?.click()", sel)
                await pg.wait_for_timeout(120)

            async def close_all():
                for _ in range(3):
                    await js_click('#confirm-root [data-action=confirm-cancel]')
                    await js_click('#modal-root [data-action=close-modal]')

            async def visit(v):
                await close_all()
                await pg.evaluate("(v)=>{const b=document.createElement('button');b.setAttribute('data-action','nav');b.setAttribute('data-view',v);b.hidden=true;document.body.appendChild(b);b.click();b.remove();}", v)
                await pg.wait_for_timeout(150)

            async def measure(key):
                report[dev + ':' + key] = await pg.evaluate(MEASURE, dev == 'phone')

            await visit('dashboard')
            await js_click('[data-action=load-demo]')
            await js_click('[data-action=confirm-ok]')
            await pg.wait_for_timeout(2500)
            for v in VIEWS:
                await visit(v)
                await measure(v)
                acts = await pg.evaluate("()=>[...new Set([...document.querySelectorAll('#app-view [data-action]')].map(e=>e.getAttribute('data-action')))]")
                for a in acts:
                    if not SAFE.match(a):
                        continue
                    await visit(v)
                    if v == 'log' and a != 'log-pick':
                        await js_click('#app-view [data-action=log-pick]')
                    await js_click(f'#app-view [data-action={a}]')
                    await pg.wait_for_timeout(150)
                    if await pg.evaluate("()=>!document.getElementById('modal-root').classList.contains('hidden')"):
                        await measure(f'{v}:{a}')
            if dev == 'phone':
                for sheet in ['open-more-sheet', 'open-quick-capture']:
                    await close_all()
                    await js_click(f'[data-action={sheet}]')
                    await pg.wait_for_timeout(200)
                    await measure(sheet)
            await close_all()
        await b.close()
    json.dump(report, open(out, 'w'), indent=1)
    for kind in ['small', 'low', 'tiny']:
        c = Counter()
        states = 0
        for k, v in report.items():
            if v[kind]:
                states += 1
            for item in v[kind]:
                c[(k.split(':')[0], str(item[0]), item[-1].split(' "')[0])] += 1
        total = sum(c.values())
        print(f'\n== {kind}: {total} in {states} of {len(report)} states')
        for (dev, val, what), n in c.most_common(25):
            print(f'  {n:4} {dev:5} {val:>8}  {what}')


asyncio.run(main(sys.argv[1]))
