# Pictures of the navigation at the widths where it changes, collapsed and open:
#   python3 tools/rail-pictures.py <out folder> [dist folder]
# Needs Python Playwright; set CHROMIUM_PATH to a Chromium binary.
import asyncio, os, pathlib, sys
from playwright.async_api import async_playwright

OUT = pathlib.Path(sys.argv[1])
DIST = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else 'dist').resolve()
SIZES = [(599, 900, True), (600, 900, True), (820, 1180, True), (844, 390, True), (1023, 760, False), (1024, 760, False), (1366, 860, False)]


async def route(r):
    u = r.request.url.split('http://app.test/')[1] or 'index.html'
    f = DIST / u.split('?')[0]
    if not f.exists():
        return await r.fulfill(status=404, body='')
    await r.fulfill(body=f.read_bytes(), content_type={'.html': 'text/html', '.css': 'text/css'}.get(f.suffix, 'text/javascript'))


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None)
        for w, h, touch in SIZES:
            ctx = await b.new_context(viewport={'width': w, 'height': h}, has_touch=touch, is_mobile=touch, timezone_id='America/New_York', locale='en-US')
            await ctx.route('http://app.test/**', route)
            pg = await ctx.new_page()
            await pg.clock.set_fixed_time('2026-12-26T15:00:00')
            await pg.goto('http://app.test/index.html')
            await pg.wait_for_timeout(600)
            click = "(s)=>document.querySelector(s)?.click()"
            await pg.evaluate(click, '[data-action=load-demo]')
            await pg.wait_for_timeout(200)
            await pg.evaluate(click, '[data-action=confirm-ok]')
            await pg.wait_for_timeout(2500)
            for v in ['dashboard', 'genealogy', 'recipes']:
                await pg.evaluate(click, f'#sidebar-nav [data-view={v}]')
                await pg.wait_for_timeout(250)
                await pg.screenshot(path=str(OUT / f'{w}x{h}-{v}.png'))
                over = await pg.evaluate('()=>document.documentElement.scrollWidth-innerWidth')
                if over > 0:
                    print(f'{w}x{h} {v}: {over}px wider than the screen')
            await pg.evaluate(click, '#rail-toggle')
            await pg.wait_for_timeout(300)
            await pg.screenshot(path=str(OUT / f'{w}x{h}-toggled.png'))
            await ctx.close()
        await b.close()


asyncio.run(main())
