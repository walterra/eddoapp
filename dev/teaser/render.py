"""Renders deterministic browser frames and validates seek-return equality."""
import concurrent.futures
import hashlib
import json
from pathlib import Path
import subprocess
import sys

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
CONFIG = json.loads((HERE / 'timeline.json').read_text())
OUT = HERE / 'runtime' / 'render'
OUT.mkdir(parents=True, exist_ok=True)
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'


def browser_page(playwright, preview=False):
    browser = playwright.chromium.launch(executable_path=CHROME)
    page = browser.new_page(viewport={'width': 1280, 'height': 720},
                            device_scale_factor=0.75 if preview else 1.5)
    page.goto((HERE / 'teaser.html').as_uri())
    page.evaluate('document.fonts.ready')
    page.wait_for_function('Object.values(cache).every(i => i.complete)')
    return browser, page


def render_at(page, time):
    page.evaluate('async t => { render(t); await document.getElementById("shot").decode(); }', time)


def stills():
    with sync_playwright() as playwright:
        browser, page = browser_page(playwright)
        for time in [0, 2, 7, 13, 19, 25, 28, 31.7, 35, 37.9]:
            render_at(page, time)
            first = page.screenshot(path=str(OUT / f'still-{time}.png'))
            page.evaluate('render(33)')
            render_at(page, time)
            assert hashlib.sha256(first).digest() == hashlib.sha256(page.screenshot()).digest()
        browser.close()
    print('seek-return: 10/10 pass')


def segment(index, preview=False):
    fps = 12 if preview else CONFIG['fps']
    start, end = CONFIG['cuts'][index:index + 2]
    filename = OUT / f'{"preview" if preview else "scene"}-{index}.mp4'
    encoder = subprocess.Popen([
        'ffmpeg', '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', str(fps),
        '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast',
        '-crf', '18', '-pix_fmt', 'yuv420p', str(filename)], stdin=subprocess.PIPE)
    with sync_playwright() as playwright:
        browser, page = browser_page(playwright, preview)
        for frame in range(round(start * fps), round(end * fps)):
            render_at(page, frame / fps)
            encoder.stdin.write(page.screenshot(type='jpeg', quality=94))
        browser.close()
    encoder.stdin.close()
    if encoder.wait() != 0:
        raise RuntimeError('Frame encoding failed')
    return filename


def render(preview=False):
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        clips = list(pool.map(lambda i: segment(i, preview), range(len(CONFIG['cuts']) - 1)))
    manifest = OUT / 'concat.txt'
    manifest.write_text(''.join(f"file '{clip}'\n" for clip in clips))
    target = OUT / ('preview.mp4' if preview else 'picture.mp4')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0',
                    '-i', str(manifest), '-c', 'copy', '-movflags', '+faststart', str(target)], check=True)
    print(target)


if __name__ == '__main__':
    if 'stills' in sys.argv:
        stills()
    else:
        render('preview' in sys.argv)
