#!/usr/bin/env python3
"""Deterministic parallel headless Chrome Three.js frame renderer + FFmpeg encoder."""
import concurrent.futures
import http.server
import os
import socketserver
import subprocess
import sys
import threading
import time
from playwright.sync_api import sync_playwright

DEMO_DIR = "/home/antigravity/asmr-renovation-style/demo"
FRAMES_DIR = os.path.join(DEMO_DIR, "frames")
OUT_MP4 = os.path.join(DEMO_DIR, "demo_20s_churrasqueira.mp4")
AUDIO_WAV = os.path.join(DEMO_DIR, "audio.wav")
FPS = 30
DURATION = 20.0
TOTAL_FRAMES = int(FPS * DURATION)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DEMO_DIR, **kwargs)

    def log_message(self, format, *args):
        pass


def start_server():
    httpd = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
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
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-webgl",
                "--ignore-gpu-blocklist",
                "--no-sandbox",
            ],
        )
        page = browser.new_page(viewport={"width": 720, "height": 1280})
        page.goto(url, wait_until="networkidle")
        page.wait_for_function("window.__SCENE_READY__ === true", timeout=90000)

        for idx, ts in indices:
            page.evaluate(f"window.renderAtTime({ts:.5f})")
            if is_kf:
                out_path = os.path.join(out_dir, f"kf_{idx+1:02d}_{ts:.2f}s.png")
            else:
                out_path = os.path.join(out_dir, f"frame_{idx:04d}.png")
            page.screenshot(path=out_path, type="png")
        browser.close()
    return worker_id, len(indices)


def main():
    os.makedirs(FRAMES_DIR, exist_ok=True)
    keyframes_only = "--keyframes" in sys.argv
    if keyframes_only:
        times = [0.0, 0.8, 2.1, 3.15, 3.9, 5.2, 6.6, 7.5, 8.3, 9.6, 11.2, 14.5, 16.5, 19.5]
        out_dir = os.path.join(DEMO_DIR, "keyframes")
        os.makedirs(out_dir, exist_ok=True)
        workers = 2
    else:
        times = [i / FPS for i in range(TOTAL_FRAMES)]
        out_dir = FRAMES_DIR
        workers = 3

    httpd, port = start_server()
    url = f"http://127.0.0.1:{port}/index.html"
    t0 = time.time()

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
            if not (
                os.path.exists(os.path.join(out_dir, f"frame_{idx:04d}.png"))
                and os.path.getmtime(os.path.join(out_dir, f"frame_{idx:04d}.png")) > scene_mtime
            )
        ]
    chunks = [pairs[i::workers] for i in range(workers)]
    tasks = [(wid, url, ch, out_dir, keyframes_only) for wid, ch in enumerate(chunks) if ch]

    print(f"Launching {len(tasks)} parallel Chrome workers for {len(pairs)} frames...", flush=True)
    with concurrent.futures.ProcessPoolExecutor(max_workers=len(tasks)) as ex:
        for wid, count in ex.map(render_chunk, tasks):
            print(f"Worker {wid} finished {count} frames ({time.time()-t0:.1f}s)", flush=True)

    httpd.shutdown()

    if not keyframes_only and "--no-encode" not in sys.argv:
        print("Encoding MP4 with FFmpeg...", flush=True)
        cmd = [
            "ffmpeg", "-y", "-v", "error",
            "-framerate", str(FPS),
            "-i", os.path.join(FRAMES_DIR, "frame_%04d.png"),
            "-i", AUDIO_WAV,
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "17", "-preset", "medium",
            "-c:a", "aac", "-b:a", "192k", "-shortest",
            OUT_MP4,
        ]
        subprocess.run(cmd, check=True)
        print(f"Done! Encoded {OUT_MP4} in {time.time()-t0:.1f}s total", flush=True)


if __name__ == "__main__":
    main()
