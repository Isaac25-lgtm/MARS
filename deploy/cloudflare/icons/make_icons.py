"""Render the installed-app (PWA) icons from the emblem SVG. Run once after changing the artwork:
    python make_icons.py
Writes PNGs next to this script; the deploy step copies them over the DHIS2 default icons in deploy/cloudflare/public.
Needs Python Playwright with Chrome (local tool only; not part of the app)."""
import asyncio
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent
FIGURE = ('<circle cx="25" cy="18.5" r="5.6" fill="#f7efe0"/>'
          '<path d="M14.5 50c0-14 4.6-23 11-23 5.6 0 9.2 4.2 10.4 9.6-3.9-1.6-8.8-.6-11.6 3.1 4.3 4.4 12 5 18 .8 1.5-1 2.7-.3 2.2 1.2C42 47 34.6 50 28 50z" fill="#f7efe0"/>'
          '<circle cx="38" cy="31" r="4.6" fill="#e8c56e"/>'
          '<path d="M27.8 41.2c2.6-3.6 7.8-5 12.4-2.6-3.3 4-8.8 5.1-12.4 2.6z" fill="#e8c56e"/>'
          '<path d="M41 20.5h3.2l1.6-3.4 2.2 6.6 1.7-3.2h3" fill="none" stroke="#e5484d" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>')
# full-bleed tile (home-screen icons; platforms apply their own mask). Figure kept inside the 80% safe zone.
TILE = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><radialGradient id="g" cx="35%" cy="28%" r="85%">'
        '<stop offset="0" stop-color="#2a6a60"/><stop offset="1" stop-color="#0f2e29"/></radialGradient></defs>'
        '<rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="32" r="24.5" fill="none" stroke="#d9b25f" stroke-width="1.3"/>'
        f'<g transform="translate(32 32) scale(.72) translate(-32 -32)">{FIGURE}</g></svg>')
# round badge on transparent background (browser tabs / favicons)
BADGE = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><radialGradient id="g" cx="35%" cy="30%" r="75%">'
         '<stop offset="0" stop-color="#2a6a60"/><stop offset="1" stop-color="#123630"/></radialGradient></defs>'
         '<circle cx="32" cy="32" r="31" fill="url(#g)"/><circle cx="32" cy="32" r="28.2" fill="none" stroke="#d9b25f" stroke-width="1.8"/>'
         f'{FIGURE}</svg>')
OUT = {
    "android-chrome-192x192.png": (TILE, 192), "android-chrome-384x384.png": (TILE, 384), "android-chrome-512x512.png": (TILE, 512),
    "apple-touch-icon.png": (TILE, 180), "mstile-150x150.png": (TILE, 150), "dhis2-app-icon.png": (BADGE, 48),
    "favicon-16x16.png": (BADGE, 16), "favicon-32x32.png": (BADGE, 32), "favicon-48x48.png": (BADGE, 48),
}


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe", headless=True)
        for name, (svg, size) in OUT.items():
            pg = await b.new_page(viewport={"width": size, "height": size}, device_scale_factor=1)
            await pg.set_content(f'<html><body style="margin:0;background:transparent">{svg.replace("<svg ", f"<svg width=\"{size}\" height=\"{size}\" ", 1)}</body></html>')
            await pg.screenshot(path=str(HERE / name), omit_background=True)
            await pg.close()
        (HERE / "icon.svg").write_text(BADGE, encoding="utf-8")
        await b.close()

asyncio.run(main())
