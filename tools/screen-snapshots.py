# Captures every screen and window of a built app (dist/) with a fixed clock and
# the demo lab, on a phone and a computer: the markup and the visible text.
# With LOOKS=1 it records every element's place, size and look instead, also on a
# tablet, a wide screen and with large text: for changes to the styles.
# Used to prove a refactor changes nothing:
#   python3 tools/screen-snapshots.py before.json <dist folder of the old build>
#   python3 tools/screen-snapshots.py after.json dist
#   python3 tools/screen-snapshots-diff.py before.json after.json
# Needs Python Playwright; set CHROMIUM_PATH to a Chromium binary.
import asyncio, json, os, pathlib, re, sys
from playwright.async_api import async_playwright
DIST = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else 'dist').resolve()
VIEWS = ['today','dashboard','genealogy','cultures','recipes','inventory','notes','gallery','tasks','log','settings']
SAFE = re.compile(r'^(open-(?!more-sheet|sidebar)[a-z-]+|edit-harvest|repeat-batch|culture-start-batch|culture-transfer|set-gen-tab|log-pick|log-open|toggle-done-tasks|toggle-compare-mode|toggle-ready-filter|lineage-focus|list-more|select-inspector-batch|delete-[a-z-]+|pick-group-field)$')
async def route(r):
    u = r.request.url.split('http://app.test/')[1] or 'index.html'
    f = DIST / u.split('?')[0]
    if not f.exists(): return await r.fulfill(status=404, body='')
    await r.fulfill(body=f.read_bytes(), content_type={'.html':'text/html','.css':'text/css'}.get(f.suffix,'text/javascript'))
NORM = [(re.compile(r'\b(ev|tsk|har|nt|ph|stk|b|bat|cul|rec|inv|str|t)_[a-z0-9]{6,}\b'), r'\1_ID'),
        (re.compile(r'blob:[^"\')\s]+'), 'blob:X')]
def norm(s):
    for r, t in NORM: s = r.sub(t, s)
    return s
LOOKS = os.environ.get('LOOKS') == '1'
JS_LOOKS = """() => { const P = ['display','position','color','backgroundColor','backgroundImage','fontSize','fontWeight','fontFamily','fontStyle',
  'lineHeight','letterSpacing','textAlign','textTransform','textDecorationLine','whiteSpace','overflowX','overflowY','opacity','visibility','cursor','zIndex','transform',
  'marginTop','marginRight','marginBottom','marginLeft','paddingTop','paddingRight','paddingBottom','paddingLeft','borderTopWidth','borderRightWidth',
  'borderBottomWidth','borderLeftWidth','borderTopColor','borderLeftColor','borderTopStyle','borderTopLeftRadius','borderBottomRightRadius','boxShadow','flexGrow',
  'flexShrink','flexWrap','flexDirection','justifyContent','alignItems','columnGap','rowGap','gridTemplateColumns','minWidth','maxWidth','minHeight','maxHeight',
  'objectFit','accentColor','outlineColor','wordBreak','overflowWrap','filter','fill','stroke'];
  return [...document.body.querySelectorAll('*')].filter((e) => !['SCRIPT','STYLE'].includes(e.tagName) && !e.closest('#toast-root,.wait')).map((e) => {
    const r = e.getBoundingClientRect(), c = getComputedStyle(e);
    return [e.tagName, e.id, Math.round(r.x*10)/10, Math.round(r.y*10)/10, Math.round(r.width*10)/10, Math.round(r.height*10)/10, ...P.map((p) => c[p])].join('|'); }).join('\\n'); }"""
JS_ACTIONS = """(scope) => { const root = document.querySelector(scope); if (!root) return [];
  const seen = new Map(); for (const el of root.querySelectorAll('[data-action]')) { const a = el.getAttribute('data-action');
    const key = a + '|' + (el.getAttribute('data-tab')||''); if (!seen.has(key)) seen.set(key, [a, el.getAttribute('data-tab')||'']); }
  return [...seen.values()]; }"""
async def main(out):
    snaps = {}
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None)
        sizes = [('phone', {'width':390,'height':844}), ('desk', {'width':1280,'height':800})]
        if LOOKS: sizes += [('tablet', {'width':820,'height':1100}), ('wide', {'width':1700,'height':1000}), ('phone-large', {'width':390,'height':844}), ('desk-large', {'width':1280,'height':800})]
        for name, vp in sizes:
            ctx = await b.new_context(viewport=vp, has_touch=name.startswith('phone'), is_mobile=name.startswith('phone'), timezone_id='America/New_York', locale='en-US')
            await ctx.route('http://app.test/**', route)
            pg = await ctx.new_page()
            await pg.clock.set_fixed_time('2026-12-26T15:00:00')
            errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto('http://app.test/index.html'); await pg.wait_for_timeout(800)
            async def js_click(sel):
                await pg.evaluate("(s)=>document.querySelector(s)?.click()", sel); await pg.wait_for_timeout(120)
            if name.endswith('-large'): await pg.evaluate("()=>{document.documentElement.style.fontSize='150%';document.documentElement.dataset.text='large'}")
            async def grab(key):
                if LOOKS:
                    await pg.evaluate("()=>{document.activeElement?.blur?.();document.getAnimations().forEach(a=>{try{a.finish()}catch{}})}")
                    snaps[name+':'+key] = await pg.evaluate(JS_LOOKS); return
                h = await pg.evaluate("()=>[document.querySelector('#app-view')?.innerHTML||'', document.querySelector('#modal-root')?.innerHTML||'', (document.querySelector('#app-view')?.innerText||'') + '\\n<<MODAL>>\\n' + (document.querySelector('#modal-root')?.innerText||'')]")
                snaps[name+':'+key+'#text'] = norm(h[2])
                snaps[name+':'+key] = norm(h[0]) if not h[1].strip() else norm(h[0]) + '\n<<MODAL>>\n' + norm(h[1])
            async def close_all():
                for _ in range(3):
                    await js_click('#modal-root [data-action=confirm-cancel]')
                    await js_click('#modal-root [data-action=close-modal]')
            async def visit(v, phase):
                await close_all()
                await pg.evaluate("(v)=>{const b=document.createElement('button');b.setAttribute('data-action','nav');b.setAttribute('data-view',v);b.hidden=true;document.body.appendChild(b);b.click();b.remove();}", v)
                await pg.wait_for_timeout(150)
            for phase in ['empty', 'demo']:
                if phase == 'demo':
                    await visit('dashboard', phase)
                    await js_click('[data-action=load-demo]'); await js_click('[data-action=confirm-ok]'); await pg.wait_for_timeout(2500)
                    await visit('genealogy', phase)
                    n = await pg.evaluate("()=>document.querySelector('#app-view').innerText.includes('PO-')")
                    assert n, 'demo data did not load: ' + (await pg.evaluate("()=>document.querySelector('#app-view').innerText.slice(0,300)"))
                for v in VIEWS:
                    await visit(v, phase); await grab(f'{phase}:{v}')
                    for a, tab in await pg.evaluate(JS_ACTIONS, '#app-view'):
                        if not SAFE.match(a): continue
                        sel = f"#app-view [data-action={a}]" + (f"[data-tab={tab}]" if tab else '')
                        await visit(v, phase)
                        if v == 'log' and a != 'log-pick': await js_click('#app-view [data-action=log-pick]')
                        await js_click(sel); await pg.wait_for_timeout(150); await grab(f'{phase}:{v}:{a}:{tab}')
                        if LOOKS and name != 'phone' and name != 'desk': continue
                        # one level inside a window
                        for a2, tab2 in await pg.evaluate(JS_ACTIONS, '#modal-root'):
                            if not SAFE.match(a2) or a2 == a: continue
                            await visit(v, phase)
                            if v == 'log' and a != 'log-pick': await js_click('#app-view [data-action=log-pick]')
                            await js_click(sel); await pg.wait_for_timeout(150)
                            await js_click(f"#modal-root [data-action={a2}]" + (f"[data-tab={tab2}]" if tab2 else '')); await pg.wait_for_timeout(150)
                            await grab(f'{phase}:{v}:{a}:{tab}>{a2}:{tab2}')
                for a in ['open-export','open-trash','open-backups','open-labs','open-restore','open-privacy','open-about','open-phone-sync']:
                    await close_all(); await js_click('[data-action=open-more-sheet]'); await grab(f'{phase}:more')
                    await js_click(f'[data-action={a}]'); await pg.wait_for_timeout(200); await grab(f'{phase}:more:{a}')
            snaps[name+':errors'] = '\n'.join(errs)
        await b.close()
    json.dump(snaps, open(out,'w'), indent=0, sort_keys=True)
    print(len(snaps), 'snapshots;', 'errors:', [snaps[k] for k in snaps if k.endswith(':errors') and snaps[k]])
asyncio.run(main(sys.argv[1]))
