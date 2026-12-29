#!/usr/bin/env python3
"""Parallel headless Chrome Three.js renderer + viral hook + universal mobile-ready H.264 Main@L4.0 faststart encoder (65.0s)."""
import concurrent.futures
import http.server
import os
import socketserver
import subprocess
import sys
import threading
import time
from playwright.sync_api import sync_playwright

DEMO_DIR = "/home/antigravity/asmr-renovation-style/demo_65s_sala_cozinha"
FRAMES_DIR = os.path.join(DEMO_DIR, "frames")
OUT_MP4 = os.path.join(DEMO_DIR, "demo_65s_sala_cozinha_integrada.mp4")
HOOK_PNG = os.path.join(DEMO_DIR, "hook_overlay.png")
AUDIO_WAV = os.path.join(DEMO_DIR, "audio.wav")
FPS = 30
DURATION = 65.0
TOTAL_FRAMES = int(FPS * DURATION)

HOOK_HTML = """<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    width: 720px; height: 1280px; background: transparent; overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "DejaVu Sans", sans-serif;
  }
  .wrap {
    position: absolute; top: 190px; left: 42px; right: 42px;
    display: flex; flex-direction: column; align-items: center; text-align: center;
  }
  .pill {
    display: inline-flex; align-items: center; gap: 8px;
    padding: 9px 20px; border-radius: 999px;
    background: rgba(16, 18, 22, 0.78); border: 1.5px solid rgba(255, 255, 255, 0.22);
    color: #f3ede4; font-size: 19px; font-weight: 700; letter-spacing: 2.2px; text-transform: uppercase;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.30); margin-bottom: 16px;
  }
  .dot { width: 9px; height: 9px; border-radius: 50%; background: #ffaa4c; box-shadow: 0 0 10px #ffaa4c; }
  .headline-box {
    padding: 18px 26px 20px 26px; border-radius: 22px;
    background: rgba(14, 16, 20, 0.68); border: 1.5px solid rgba(255, 255, 255, 0.16);
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.38);
  }
  .headline {
    color: #ffffff; font-size: 44px; font-weight: 800; line-height: 1.12; letter-spacing: -0.8px;
    text-shadow: 0 3px 14px rgba(0, 0, 0, 0.45);
  }
  .accent { color: #ffbd69; }
  .sub {
    margin-top: 10px; color: rgba(242, 236, 226, 0.92);
    font-size: 21px; font-weight: 600; letter-spacing: 0.2px;
  }
</style>
</head>
<body>
  <div class="wrap">
    <div class="pill"><span class="dot"></span>ANTES E DEPOIS</div>
    <div class="headline-box">
      <div class="headline">Sala e cozinha <span class="accent">4×6m</span><br>integradas com ilha</div>
      <div class="sub">Do reboco cru à casa dos sonhos</div>
    </div>
  </div>
</body>
</html>
"""


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DEMO_DIR, **kwargs)

    def log_message(self, format, *args):
        pass


def start_server():
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), QuietHandler)
    httpd.daemon_threads = True
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def render_chunk(args):
    worker_id, url, indices, out_dir, is_kf = args
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/google-chrome",
            headless=True,
            args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--no-sandbox"],
        )
        page = browser.new_page(viewport={"width": 720, "height": 1280})
        page.on("pageerror", lambda err: print("PAGEERROR:", err, flush=True))
        page.goto(url, wait_until="domcontentloaded", timeout=90000)
        page.wait_for_function("window.__SCENE_READY__ === true", timeout=90000)
        for idx, ts in indices:
            page.evaluate(f"window.renderAtTime({ts:.5f})")
            out_path = os.path.join(out_dir, f"kf_{idx+1:02d}_{ts:.2f}s.png" if is_kf else f"frame_{idx:04d}.png")
            page.screenshot(path=out_path, type="png")
        browser.close()
    return worker_id, len(indices)


def render_hook_png():
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True, args=["--no-sandbox"])
        page = browser.new_page(viewport={"width": 720, "height": 1280})
        page.set_content(HOOK_HTML)
        page.screenshot(path=HOOK_PNG, type="png", omit_background=True)
        browser.close()


def main():
    os.makedirs(FRAMES_DIR, exist_ok=True)
    keyframes_only = "--keyframes" in sys.argv
    if keyframes_only:
        times = [0.0, 2.2, 4.6, 7.6, 10.6, 13.0, 16.5, 20.5, 24.5, 27.5, 31.5, 35.5, 41.5, 48.0, 54.0, 59.5, 62.5, 64.5]
        out_dir = os.path.join(DEMO_DIR, "keyframes")
        os.makedirs(out_dir, exist_ok=True)
        workers = 3
    else:
        times = [i / FPS for i in range(TOTAL_FRAMES)]
        out_dir = FRAMES_DIR
        workers = 4

    pairs = list(enumerate(times))
    if "--start" in sys.argv:
        s_idx = int(sys.argv[sys.argv.index("--start") + 1])
        pairs = [(i, ts) for i, ts in pairs if i >= s_idx]
    if "--end" in sys.argv:
        e_idx = int(sys.argv[sys.argv.index("--end") + 1])
        pairs = [(i, ts) for i, ts in pairs if i < e_idx]
    if "--resume" in sys.argv and not keyframes_only:
        scene_mtime = os.path.getmtime(os.path.join(DEMO_DIR, "scene.js"))
        pairs = [
            (idx, ts) for idx, ts in pairs
            if not (os.path.exists(os.path.join(out_dir, f"frame_{idx:04d}.png")) and os.path.getmtime(os.path.join(out_dir, f"frame_{idx:04d}.png")) > scene_mtime)
        ]

    t0 = time.time()
    if pairs:
        httpd, port = start_server()
        url = f"http://127.0.0.1:{port}/index.html"
        chunks = [pairs[i::workers] for i in range(workers)]
        tasks = [(wid, url, ch, out_dir, keyframes_only) for wid, ch in enumerate(chunks) if ch]
        print(f"Launching {len(tasks)} parallel Chrome workers for {len(pairs)} frames...", flush=True)
        with concurrent.futures.ProcessPoolExecutor(max_workers=len(tasks)) as ex:
            for wid, count in ex.map(render_chunk, tasks):
                print(f"Worker {wid} finished {count} frames ({time.time()-t0:.1f}s)", flush=True)
        httpd.shutdown()

    if not keyframes_only and "--no-encode" not in sys.argv:
        render_hook_png()
        fc = (
            "[1:v]format=rgba,fade=t=out:st=2.70:d=0.50:alpha=1[hook];"
            "[0:v][hook]overlay=0:0:eof_action=pass:enable='lte(t,3.25)'[vout]"
        )
        # Universal mobile/Drive/Reels-ready H.264 Main@L4.0 + faststart!
        cmd = [
            "ffmpeg", "-y", "-v", "error",
            "-framerate", str(FPS),
            "-i", os.path.join(FRAMES_DIR, "frame_%04d.png"),
            "-loop", "1", "-t", "3.4", "-i", HOOK_PNG,
            "-i", AUDIO_WAV,
            "-filter_complex", fc,
            "-map", "[vout]", "-map", "2:a",
            "-c:v", "libx264", "-profile:v", "main", "-level", "4.0",
            "-pix_fmt", "yuv420p", "-crf", "20", "-maxrate", "4500k", "-bufsize", "9000k", "-preset", "fast",
            "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
            "-movflags", "+faststart", "-shortest",
            OUT_MP4,
        ]
        subprocess.run(cmd, check=True)
        print(f"Done! Encoded {OUT_MP4} in {time.time()-t0:.1f}s total", flush=True)


if __name__ == "__main__":
    main()
