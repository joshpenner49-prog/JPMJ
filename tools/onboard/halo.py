# Halo livery for the onboard edit, after JP's mockup: along the top of the halo hoop,
# "JP MOTORSPORT JOURNAL | EST. 2026" on the left, the JP mark in the centre, "#88" on the right. All white.
# Laid out in the reference frame (the 'halo' block of a config), moved with the halo tracking,
# and hidden wherever something bright (the driver's white gloves) passes in front of the halo.
import os, numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont
from scipy.spatial import cKDTree
HERE = os.path.dirname(os.path.abspath(__file__)); FD = HERE + '/fonts/'
W, H, SS = 1280, 720, 4

def text_img(text, fnt, track=0.0):
    d = ImageDraw.Draw(Image.new('L', (1, 1)))
    w = int(sum(d.textlength(c, font=fnt) + track for c in text) - track) + 8
    a, b = fnt.getmetrics(); im = Image.new('L', (w, a + b + 8), 0); dr = ImageDraw.Draw(im); x = 4
    for c in text: dr.text((x, 4), c, font=fnt, fill=255); x += dr.textlength(c, font=fnt) + track
    return np.array(im).astype(np.float32) / 255, a + 4   # image, baseline row

def crop_x(a):
    cols = np.where(a.max(0) > 0.02)[0]; return a[:, cols[0]:cols[-1] + 1]

def strip_from(parts, height):
    """parts: list of (img, baseline_row or None for centred, gap_after). Baselines aligned on one row."""
    base = int(height * 0.72); out = []
    for img, bl, gap in parts:
        img = crop_x(img); h = img.shape[0]
        top = base - bl if bl is not None else (height - h) // 2
        col = np.zeros((height, img.shape[1]), np.float32)
        y0, y1 = max(0, top), min(height, top + h); col[y0:y1] = img[y0 - top:y1 - top]
        out += [col, np.zeros((height, int(gap)), np.float32)]
    return np.hstack(out)

class Arch:
    def __init__(self, pts, deg=4):
        P = np.array(pts, float); t = np.linspace(0, 1, len(P)); tt = np.linspace(0, 1, 2000)
        C = np.stack([np.polyval(np.polyfit(t, P[:, 0], deg), tt), np.polyval(np.polyfit(t, P[:, 1], deg), tt)], 1)
        self.C = C; self.s = np.r_[0, np.cumsum(np.hypot(*np.diff(C, axis=0).T))]
        T = np.gradient(C, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
        self.N = np.stack([T[:, 1], -T[:, 0]], 1)          # toward the outside of the hoop (up)
        self.tree = cKDTree(C)
    def s_at_x(self, x): return float(self.s[np.argmin(abs(self.C[:, 0] - x))])
    def lay(self, strip, s0, n_off=0.0):
        """Lay a strip (rendered at SS x, centred on its middle row) along the arc from arc length s0."""
        hs, ws = strip.shape
        yy, xx = np.mgrid[0:H, 0:W]; Q = np.stack([xx.ravel(), yy.ravel()], 1).astype(float)
        d, i = self.tree.query(Q, distance_upper_bound=40); ok = np.isfinite(d); i = np.where(ok, i, 0)
        n = ((Q - self.C[i]) * self.N[i]).sum(1) - n_off
        U = (self.s[i] - s0) * SS; V = (hs / SS / 2 - n) * SS
        U[~ok] = -1e5
        return cv2.remap(strip, U.reshape(H, W).astype(np.float32), V.reshape(H, W).astype(np.float32), cv2.INTER_AREA if False else cv2.INTER_LINEAR, borderValue=0)

def build(cfg):
    hz = cfg['halo']; arc = Arch(hz['arch']); A = np.zeros((H, W), np.float32)
    F = lambda n, px: ImageFont.truetype(FD + n, int(round(px * SS)))
    # left: JP MOTORSPORT JOURNAL | EST. 2026  (ends at x = left_end)
    wm, wb = text_img('JP MOTORSPORT JOURNAL', F('Inter-Bold.otf', hz['wm_px']), track=0.06 * hz['wm_px'] * SS)
    est, eb = text_img('EST. 2026', F('Inter-SemiBold.otf', hz['est_px']), track=0.08 * hz['est_px'] * SS)
    hgt = int(hz['wm_px'] * SS * 1.6)
    bar = np.zeros((int(hz['wm_px'] * SS * 1.25), max(2, int(0.09 * hz['wm_px'] * SS))), np.float32) + 0.9
    left = strip_from([(wm, wb, hz['gap'] * SS), (bar, None, hz['gap'] * SS), (est, eb, 0)], hgt)
    s_end = arc.s_at_x(hz['left_end']); A = np.maximum(A, arc.lay(left, s_end - left.shape[1] / SS))
    # centre: the JP mark, italic
    mk = cv2.imread(os.path.join(HERE, hz['mark']), cv2.IMREAD_UNCHANGED)[..., 3].astype(np.float32) / 255
    r = cv2.boundingRect((mk > 0.05).astype(np.uint8)); mk = mk[r[1]:r[1] + r[3], r[0]:r[0] + r[2]]
    mh = int(hz['mark_px'] * SS); mw = int(mk.shape[1] * mh / mk.shape[0] * hz.get('mark_wide', 1.0))
    mk = cv2.resize(mk, (mw, mh), interpolation=cv2.INTER_AREA)
    sh = hz.get('italic', 0.22); pad = int(sh * mh) + 2
    mk = cv2.warpAffine(mk, np.float32([[1, -sh, sh * mh], [0, 1, 0]]), (mw + pad, mh))
    mk = np.pad(mk, ((int(mh * 0.2),) * 2, (0, 0)))
    A = np.maximum(A, arc.lay(mk, arc.s_at_x(hz['mark_x']) - mk.shape[1] / SS / 2, hz.get('mark_n', 0)))
    # right: #88, bold italic (starts at x = num_x)
    nb, _ = text_img('#88', F('Inter-ExtraBoldItalic.otf', hz['num_px']), track=0.02 * hz['num_px'] * SS)
    nb = crop_x(nb); rows = np.where(nb.max(1) > 0.02)[0]; nb = nb[rows[0]:rows[-1] + 1]
    nb = np.pad(nb, ((int(nb.shape[0] * 0.2),) * 2, (0, 0)))
    A = np.maximum(A, arc.lay(nb, arc.s_at_x(hz['num_x']), hz.get('num_n', 0)))
    return cv2.GaussianBlur(A, (0, 0), 0.4)

KER = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (37, 37))   # wider than the hoop: glare along it never survives
KD = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (21, 21))
def apply(fr, A, M=None, op=0.92, bright=200):
    """M: 2x3 warp from track.py (or a (dx, dy) shift)."""
    if M is None: M = np.float32([[1, 0, 0], [0, 1, 0]])
    elif len(M) == 2 and np.ndim(M) == 1: M = np.float32([[1, 0, M[0]], [0, 1, M[1]]])
    a = cv2.warpAffine(A, M, (W, H))
    g = cv2.cvtColor(fr, cv2.COLOR_BGR2GRAY)
    # a glove in front hides the paint: big bright blobs only. Sun glare on the hoop is as bright
    # as a glove but a thin streak, so the opening removes it and the paint stays on.
    glove = cv2.morphologyEx((g > bright).astype(np.uint8), cv2.MORPH_OPEN, KER)
    glove = cv2.GaussianBlur(cv2.dilate(glove, KD).astype(np.float32), (0, 0), 2.0)
    a = (a * (1 - np.clip(glove, 0, 1)) * op)[..., None]
    return (fr * (1 - a) + 240 * a).astype(np.uint8)
