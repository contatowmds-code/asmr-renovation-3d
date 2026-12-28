#!/usr/bin/env python3
"""Render a crisp transparent Reels hook overlay (720x1280) via Chrome and composite onto the 20s MP4."""
import os
import subprocess
from playwright.sync_api import sync_playwright

DEMO_DIR = "/home/antigravity/asmr-renovation-style/demo"
IN_MP4 = os.path.join(DEMO_DIR, "demo_20s_churrasqueira.mp4")
OUT_MP4 = os.path.join(DEMO_DIR, "demo_20s_churrasqueira_hook.mp4")
HOOK_PNG = os.path.join(DEMO_DIR, "hook_overlay.png")

HTML = """<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    width: 720px;
    height: 1280px;
    background: transparent;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "DejaVu Sans", sans-serif;
  }
  .wrap {
    position: absolute;
    top: 195px;
    left: 48px;
    right: 48px;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 9px 20px;
    border-radius: 999px;
    background: rgba(16, 18, 22, 0.72);
    border: 1.5px solid rgba(255, 255, 255, 0.22);
    color: #f3ede4;
    font-size: 19px;
    font-weight: 700;
    letter-spacing: 2.2px;
    text-transform: uppercase;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.30);
    margin-bottom: 16px;
  }
  .dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: #ffaa4c;
    box-shadow: 0 0 10px #ffaa4c;
  }
  .headline-box {
    padding: 18px 28px 20px 28px;
    border-radius: 22px;
    background: rgba(14, 16, 20, 0.62);
    border: 1.5px solid rgba(255, 255, 255, 0.16);
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.36);
  }
  .headline {
    color: #ffffff;
    font-size: 46px;
    font-weight: 800;
    line-height: 1.12;
    letter-spacing: -0.8px;
    text-shadow: 0 3px 14px rgba(0, 0, 0, 0.45);
  }
  .accent {
    color: #ffbd69;
  }
  .sub {
    margin-top: 10px;
    color: rgba(242, 236, 226, 0.90);
    font-size: 21px;
    font-weight: 600;
    letter-spacing: 0.2px;
  }
</style>
</head>
<body>
  <div class="wrap">
    <div class="pill"><span class="dot"></span>ANTES E DEPOIS</div>
    <div class="headline-box">
      <div class="headline">Ideia de área de festa<br><span class="accent">3×4m</span> com churrasqueira</div>
      <div class="sub">Quintal pequeno transformado do zero</div>
    </div>
  </div>
</body>
</html>
"""


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True, args=["--no-sandbox"])
        page = browser.new_page(viewport={"width": 720, "height": 1280})
        page.set_content(HTML)
        page.screenshot(path=HOOK_PNG, type="png", omit_background=True)
        browser.close()

    # Overlay hook from t=0.00s to t=2.85s (100% visible on frame 0 as Reels cover, smooth fade-out 2.40s -> 2.85s)
    fc = (
        "[1:v]format=rgba,fade=t=out:st=2.40:d=0.45:alpha=1[hook];"
        "[0:v][hook]overlay=0:0:eof_action=pass:enable='lte(t,2.90)'[vout]"
    )
    cmd = [
        "ffmpeg", "-y", "-v", "error",
        "-i", IN_MP4,
        "-loop", "1", "-t", "3.0", "-i", HOOK_PNG,
        "-filter_complex", fc,
        "-map", "[vout]", "-map", "0:a",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "17", "-preset", "medium",
        "-c:a", "copy",
        OUT_MP4,
    ]
    subprocess.run(cmd, check=True)
    # Extract check frames at 0.0s, 1.5s, 2.65s, 3.2s
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i", OUT_MP4, "-vf", "select='eq(n,0)+eq(n,45)+eq(n,79)+eq(n,96)',scale=360:-1,tile=4x1", "-vsync", "vfr", os.path.join(DEMO_DIR, "hook_check_strip.png")],
        check=True,
    )
    print("Created:", OUT_MP4)


if __name__ == "__main__":
    main()
