# Edit an onboard lap for the site: title card, corner captions, the halo decals and an end card.
#   python3 tools/onboard/render.py tools/onboard/<id>.json out.mp4 [--preview t1,t2,...]
# Needs ffmpeg, numpy, opencv-python-headless and Pillow. Fonts are the site's own (SIL OFL, see fonts/OFL*.txt).
import json, subprocess, sys, math
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont, ImageFilter

cfg = json.load(open(sys.argv[1])); OUT = sys.argv[2]
PREVIEW = [float(x) for x in sys.argv[4].split(',')] if len(sys.argv) > 4 and sys.argv[3] == '--preview' else None
W, H, FPS = 1280, 720, 60000 / 1001   # the clips are 59.94 fps: no repeated frames
FPS_S = '60000/1001'
HERE = __import__('os').path.dirname(__import__('os').path.abspath(__file__))
FD = HERE + '/fonts/'
serif = lambda s: ImageFont.truetype(FD + 'DMSerifDisplay-Regular.ttf', s)
mono = lambda s: ImageFont.truetype(FD + 'IBMPlexMono-Medium.ttf', s)
monor = lambda s: ImageFont.truetype(FD + 'IBMPlexMono-Regular.ttf', s)

SRC = cfg['src']; T0 = cfg['in']; T1 = cfg['out']        # source in/out
LINE = cfg['line']                                         # source times of the line
END_CARD = 4.0
DUR = (T1 - T0) + END_CARD
C = [(k, v - T0, cfg['dirs'][k]) for k, v in cfg['corners'].items()]

def spaced(d, xy, text, font, fill, sp):
    x, y = xy
    for ch in text:
        d.text((x, y), ch, font=font, fill=fill); x += d.textlength(ch, font=font) + sp
    return x
def spaced_w(d, text, font, sp): return sum(d.textlength(c, font=font) + sp for c in text) - sp

# ---------- static layers ----------
ORD = {1: '1ST', 2: '2ND', 3: '3RD'}
def speed_band(g):   # fixed rule from JP's gear: 2nd-3rd low, 4th-5th medium, 6th+ high
    return 'LOW SPEED' if g <= 3 else 'MEDIUM SPEED' if g <= 5 else 'HIGH SPEED'
def detail(num):
    g = cfg.get('gears', {}).get(str(num))
    if not g: return cfg['short'].upper()
    return f"{ORD.get(g, str(g) + 'TH')} GEAR  ·  {speed_band(g)}"
def caption_layer(num, dirn):
    # sized to read on a phone: the gear / speed line is the one people squint at
    nm = cfg.get('names', {}).get(str(num))   # verified corner name (README 3b)
    dy = 10 if nm else 0                      # a named corner gets a taller top row
    BH = 164 + dy
    im = Image.new('RGBA', (900, BH), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 7, BH - 1], fill=(255, 255, 255, 255))
    d.rectangle([7, 0, 899, BH - 1], fill=(8, 8, 9, 215))
    spaced(d, (32, 20 + dy), 'TURN', mono(18), (255, 255, 255, 200), 4)
    topw = 32 + spaced_w(d, 'TURN', mono(18), 4)
    if nm:   # the name, bigger and bright, after a short rule
        tx = topw + 16
        d.line([tx, 30, tx + 18, 30], fill=(255, 255, 255, 150), width=2)
        spaced(d, (tx + 30, 14), nm.upper(), mono(26), (255, 255, 255, 255), 3)
        topw = tx + 30 + spaced_w(d, nm.upper(), mono(26), 3)
    d.text((30, 40 + dy), str(num), font=serif(96), fill=(255, 255, 255, 255))
    nx = 30 + d.textlength(str(num), font=serif(96)) + 22
    d.line([nx, 62 + dy, nx, 138 + dy], fill=(255, 255, 255, 110), width=2)
    spaced(d, (nx + 22, 66 + dy), dirn.upper(), mono(26), (255, 255, 255, 255), 3)
    spaced(d, (nx + 22, 104 + dy), detail(num), mono(22), (255, 255, 255, 225), 2)
    w = int(max(nx + 22 + spaced_w(d, dirn.upper(), mono(26), 3), nx + 22 + spaced_w(d, detail(num), mono(22), 2), topw) + 34)
    im2 = Image.new('RGBA', im.size, (0, 0, 0, 0)); im2.paste(im.crop((0, 0, w, BH)), (0, 0))
    return im2, w

def centered(d, y, text, font, fill, sp=0):
    w = spaced_w(d, text, font, sp) if sp else d.textlength(text, font=font)
    if sp: spaced(d, ((W - w) / 2, y), text, font, fill, sp)
    else: d.text(((W - w) / 2, y), text, font=font, fill=fill)

def jp_mark(h):
    im = Image.open(HERE + '/jp-letters.png').convert('RGBA')
    im = im.crop(im.getbbox()); r = h / im.height
    return im.resize((max(1, int(im.width * r)), h), Image.LANCZOS)

def title_layer():
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    mk = jp_mark(46); im.alpha_composite(mk, ((W - mk.width) // 2, 196))
    centered(d, 268, 'JP MOTORSPORT JOURNAL  ·  ONBOARD LAP', mono(16), (255, 255, 255, 210), 5)
    centered(d, 300, cfg['name'], serif(64), (255, 255, 255, 255))
    if cfg.get('flag'):   # national flag (flags/<code>.png, public domain, true proportions) in place of the rule
        fl = Image.open(f"{HERE}/flags/{cfg['flag']}.png").convert('RGBA'); fh = 26
        fl = fl.resize((round(fl.width * fh / fl.height), fh), Image.LANCZOS)
        fx, fy = (W - fl.width) // 2, 389
        d.rectangle([fx - 1, fy - 1, fx + fl.width, fy + fh], outline=(255, 255, 255, 120), width=1)
        im.alpha_composite(fl, (fx, fy)); y0 = 432
    else:
        d.line([(W / 2 - 60, 398), (W / 2 + 60, 398)], fill=(255, 255, 255, 160), width=1); y0 = 416
    centered(d, y0, cfg['facts'], mono(16), (255, 255, 255, 220), 4)
    centered(d, y0 + 30, cfg['sub'], monor(14), (255, 255, 255, 150), 3)
    return im

def end_layer():
    im = Image.new('RGBA', (W, H), (6, 6, 7, 255)); d = ImageDraw.Draw(im)
    mk = jp_mark(64); im.alpha_composite(mk, ((W - mk.width) // 2, 200))
    centered(d, 290, 'JP Motorsport Journal', serif(54), (255, 255, 255, 255))
    centered(d, 372, cfg['endline'], mono(16), (255, 255, 255, 200), 4)
    centered(d, 404, 'CIRCUIT GUIDE, CORNER BY CORNER, ON THE JOURNAL', monor(13), (255, 255, 255, 140), 3)
    centered(d, 640, cfg['legal'], monor(12), (255, 255, 255, 110), 1)
    return im

# ---------- halo decal ----------
def decal_layer():
    mk = jp_mark(64)                          # render big, then squash for the halo's top face
    mk = mk.resize((int(mk.width * 0.52), int(64 * 0.27)), Image.LANCZOS)   # ~ 15 px tall
    a = np.array(mk).astype(np.float32)
    a[..., :3] = 236; a[..., 3] *= 0.88       # off-white, like paint under lights
    im = Image.fromarray(a.astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.45))
    return im
DEC = decal_layer()
DEC_A = np.array(DEC).astype(np.float32) / 255.0
DEC_CX, DEC_CY = cfg.get('decal', [640, 479])       # single JP mark (older edits), in the reference frame
sys.path.insert(0, HERE); import halo
import track
HALO_A = halo.build(cfg) if 'halo' in cfg else None  # full halo livery, when the config has a 'halo' block

REF = None
def halo_offset(fr):
    global REF
    g = cv2.cvtColor(fr, cv2.COLOR_BGR2GRAY)
    e = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    if REF is None: return 0, 0
    y0, y1, x0, x1 = 400, 580, 470, 810
    res = cv2.matchTemplate(np.abs(e[y0:y1, x0:x1]), REF, cv2.TM_CCOEFF_NORMED)
    _, mx, _, loc = cv2.minMaxLoc(res)
    if mx < 0.35: return None
    return loc[0] - (520 - x0), loc[1] - (440 - y0)
def set_ref(fr):
    global REF
    g = cv2.cvtColor(fr, cv2.COLOR_BGR2GRAY)
    e = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    REF = np.abs(e[440:530, 520:760]).copy()

def put_decal(out, dx, dy):
    h, w = DEC_A.shape[:2]
    x = int(round(DEC_CX + dx - w / 2)); y = int(round(DEC_CY + dy - h / 2))
    if x < 0 or y < 0 or x + w > W or y + h > H: return
    roi = out[y:y + h, x:x + w].astype(np.float32)
    a = DEC_A[..., 3:4]; col = DEC_A[..., :3][..., ::-1] * 255
    out[y:y + h, x:x + w] = (roi * (1 - a) + col * a).astype(np.uint8)

def comp(base_bgr, layer, alpha=1.0, xy=(0, 0)):
    if alpha <= 0: return base_bgr
    L = np.asarray(layer).astype(np.float32); x, y = xy; h, w = L.shape[:2]
    x0, y0 = max(0, x), max(0, y); x1, y1 = min(W, x + w), min(H, y + h)
    if x1 <= x0: return base_bgr
    L = L[y0 - y:y1 - y, x0 - x:x1 - x]
    a = L[..., 3:4] / 255.0 * alpha
    roi = base_bgr[y0:y1, x0:x1].astype(np.float32)
    base_bgr[y0:y1, x0:x1] = (roi * (1 - a) + L[..., :3][..., ::-1] * a).astype(np.uint8)
    return base_bgr

CAPS = {k: caption_layer(k, dn) for k, _, dn in C}
TITLE = title_layer(); END = end_layer()
ease = lambda u: 1 - (1 - max(0, min(1, u))) ** 3

def frame_at(t, fr, off):
    out = fr.copy() if fr is not None else np.zeros((H, W, 3), np.uint8)
    lead = LINE[0] - T0
    if fr is not None and off is not None:
        if HALO_A is not None: out = halo.apply(out, HALO_A, off)
        else: put_decal(out, *off)
    # title: darken + card until just after the line
    if t < lead + 0.6:
        k = 1 - ease((t - (lead - 0.4)) / 1.0) if t > lead - 0.4 else 1.0
        out = (out.astype(np.float32) * (1 - 0.55 * k)).astype(np.uint8)
        out = comp(out, TITLE, k)
    # corner captions
    for i, (num, ct, dn) in enumerate(C):
        a = ct - 0.35; nxt = C[i + 1][1] - 0.35 if i + 1 < len(C) else 1e9
        b = min(a + 3.0, nxt)
        if a <= t < b:
            u = ease((t - a) / 0.3); v = 1 - ease((t - (b - 0.25)) / 0.25) if t > b - 0.25 else 1
            lay, w = CAPS[num]
            out = comp(out, lay, u * v, (int(56 - 30 * (1 - u)), 52))
    # fade in from black, fade out to end card
    if t < 0.5: out = (out * (t / 0.5)).astype(np.uint8)
    foot_end = T1 - T0
    if foot_end - 0.7 < t < foot_end: out = (out * ((foot_end - t) / 0.7)).astype(np.uint8)
    if t >= foot_end:
        k = ease((t - foot_end) / 0.6)
        out = comp(np.zeros((H, W, 3), np.uint8), END, k)
        if t > DUR - 0.6: out = (out * max(0, (DUR - t) / 0.6)).astype(np.uint8)
    return out

# ---------- run ----------
cap_ref = cv2.VideoCapture(SRC); cap_ref.set(cv2.CAP_PROP_POS_MSEC, cfg['ref_t'] * 1000); _, rf = cap_ref.read(); set_ref(rf)
if PREVIEW:
    cap = cv2.VideoCapture(SRC); tiles = []
    for t in PREVIEW:
        fr = None
        if t < T1 - T0:
            cap.set(cv2.CAP_PROP_POS_MSEC, (T0 + t) * 1000); _, fr = cap.read()
        off = (0, 0)
        if fr is not None and HALO_A is not None:   # walk the tracker in over the 15 frames before
            trk = track.Tracker(cfg['halo']['arch'], rf); cap.set(cv2.CAP_PROP_POS_MSEC, (T0 + t - 0.25) * 1000); m = None
            for _ in range(16): _, fr = cap.read(); m = trk.measure(fr) or m
            off = track.warp(*m) if m else track.warp(0, 0)
        elif fr is not None: off = halo_offset(fr) or (0, 0)
        tiles.append(frame_at(t, fr, off))
    for i, im in enumerate(tiles): cv2.imwrite(OUT.replace('.png', f'-{i}.png'), im)
    sys.exit()

dec = subprocess.Popen(['ffmpeg', '-v', 'error', '-ss', str(T0), '-to', str(T1), '-i', SRC, '-vf', f'fps={FPS_S},scale={W}:{H}',
                        '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-'], stdout=subprocess.PIPE)
aud = OUT + '.wav'
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', str(T0), '-to', str(T1), '-i', SRC, '-af',
                f'afade=t=in:d=0.6,afade=t=out:st={T1 - T0 - 1.2}:d=1.2,apad=pad_dur={END_CARD}', '-ac', '2', '-ar', '48000', aud], check=True)
enc = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{W}x{H}', '-r', FPS_S, '-i', '-',
                        '-i', aud, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p',
                        '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', OUT], stdin=subprocess.PIPE)
# pass 1: track the halo over the whole lap, then smooth it (track.py)
WARPS = None; misses = 0
if HALO_A is not None:
    trk = track.Tracker(cfg['halo']['arch'], rf); raw = []
    d1 = subprocess.Popen(['ffmpeg', '-v', 'error', '-ss', str(T0), '-to', str(T1), '-i', SRC, '-vf', f'fps={FPS_S},scale={W}:{H}',
                           '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-'], stdout=subprocess.PIPE)
    while True:
        buf = d1.stdout.read(W * H * 3)
        if len(buf) < W * H * 3: break
        raw.append(trk.measure(np.frombuffer(buf, np.uint8).reshape(H, W, 3)))
    d1.wait(); WARPS, misses = track.smooth(raw)
# pass 2: compose and encode
n = 0; last = (0, 0); fr = None; total = int(round(DUR * FPS)); k = -1
while n < total:
    t = n / FPS
    if t < T1 - T0:
        buf = dec.stdout.read(W * H * 3)
        if len(buf) == W * H * 3:
            fr = np.frombuffer(buf, np.uint8).reshape(H, W, 3); k += 1
            if WARPS is not None: last = WARPS[min(k, len(WARPS) - 1)]
            else:
                o = halo_offset(fr)
                if o is None: o = last; misses += 1
                last = o
    else:
        fr = None
    enc.stdin.write(frame_at(t, fr, last).tobytes()); n += 1
enc.stdin.close(); enc.wait(); dec.stdout.close(); dec.kill(); dec.wait()
print('frames', n, 'halo frames re-estimated from neighbours', misses)
