import cv2, numpy as np, subprocess, sys
from kuw import kuwahara
def paint(img):
    a = (kuwahara(img, 9) * 255).astype(np.uint8); a = (kuwahara(a, 5) * 255).astype(np.uint8)
    g = cv2.cvtColor(cv2.GaussianBlur(img, (0, 0), 1.6), cv2.COLOR_BGR2GRAY)
    e = cv2.Canny(g, 40, 110); e = cv2.GaussianBlur(cv2.dilate(e, np.ones((2, 2), np.uint8)), (0, 0), .8).astype(np.float32) / 255
    hsv = cv2.cvtColor(a, cv2.COLOR_BGR2HSV).astype(np.float32); hsv[..., 1] *= 1.25
    o = cv2.cvtColor(np.clip(hsv, 0, 255).astype(np.uint8), cv2.COLOR_HSV2BGR).astype(np.float32)
    o = o * (1 - .55 * e[..., None]) + np.array([40, 30, 24]) * .55 * e[..., None]
    h, w = o.shape[:2]; n = np.random.default_rng(1).normal(0, 1, (h, w)).astype(np.float32)
    weave = (np.sin(np.arange(w) * 1.9)[None, :] + np.sin(np.arange(h) * 1.9)[:, None]) * 2.5
    o += (cv2.GaussianBlur(n, (0, 0), .8) * 6 + weave)[..., None]
    return np.clip(o, 0, 255).astype(np.uint8)
src, ss, dur, out = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
W, H = 960, 540
dec = subprocess.Popen(["ffmpeg", "-v", "error", "-ss", ss, "-t", dur, "-i", src, "-vf", f"scale={W}:{H},fps=30", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], stdout=subprocess.PIPE)
enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H*2}", "-r", "30", "-i", "-", "-an", "-c:v", "libx264", "-crf", "25", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], stdin=subprocess.PIPE)
n = 0
while True:
    b = dec.stdout.read(W * H * 3)
    if len(b) < W * H * 3: break
    f = np.frombuffer(b, np.uint8).reshape(H, W, 3)
    enc.stdin.write(np.vstack([paint(f), f]).tobytes()); n += 1
enc.stdin.close(); enc.wait(); print("frames", n)
