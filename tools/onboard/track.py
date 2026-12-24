# Halo tracking for the onboard edit (JP's T-cam laps).
#
# The halo barely moves on screen, but the old single-patch tracker sometimes locked onto a
# barrier or horizon edge and threw the paint 30 px off the hoop. This one measures how far the
# hoop's edges have moved up or down at 13 points along the arch (each against the reference
# frame), throws out points a glove or the background spoiled (RANSAC), and fits a straight
# line through the rest: a vertical shift plus a small roll. The whole lap is measured first,
# then smoothed (median, then a short Gaussian), so one bad frame can never make the paint jump.
import cv2, numpy as np

HW, SR, PR = 10, 34, 30          # strip half-width, profile half-height, search range (px)
CX, CY = 640, 520                # roll is about the top of the hoop


def edge(fr):
    g = cv2.GaussianBlur(cv2.cvtColor(fr, cv2.COLOR_BGR2GRAY), (0, 0), 1.0)
    return np.abs(cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3))


class Tracker:
    def __init__(self, arch, ref_frame):
        arch = np.asarray(arch, np.float32)
        self.xs = np.linspace(340, 940, 13).astype(int)
        self.ys = np.interp(self.xs, arch[:, 0], arch[:, 1]).astype(int)
        E = edge(ref_frame)
        self.ref = [E[y - SR:y + SR, x - HW:x + HW].copy() for x, y in zip(self.xs, self.ys)]
        self.prev = (0.0, 0.0)
        self.rng = np.random.default_rng(1)

    def measure(self, fr):
        """(shift px, roll slope) for this frame, or None if too few points agree."""
        E = edge(fr); a0, b0 = self.prev; d = []; ok = []
        for i, (x, y) in enumerate(zip(self.xs, self.ys)):
            c = int(round(a0 + b0 * (x - CX)))
            win = E[y - SR - PR + c:y + SR + PR + c, x - HW:x + HW]
            if win.shape[0] < 2 * SR + 1: d.append(0); ok.append(False); continue
            r = cv2.matchTemplate(win, self.ref[i], cv2.TM_CCOEFF_NORMED)[:, 0]
            k = int(np.argmax(r)); d.append(k - PR + c); ok.append(r[k] > 0.5)
        d = np.array(d, float); ok = np.array(ok); xs = self.xs - float(CX)
        best = None
        for _ in range(60):
            idx = np.where(ok)[0]
            if len(idx) < 4: break
            i, j = self.rng.choice(idx, 2, replace=False)
            b = (d[j] - d[i]) / (xs[j] - xs[i]); a = d[i] - b * xs[i]
            inl = ok & (np.abs(d - (a + b * xs)) < 2.0)
            if best is None or inl.sum() > best.sum(): best = inl
        if best is None or best.sum() < 5: return None
        b, a = np.polyfit(xs[best], d[best], 1)
        if abs(a) > 25 or abs(b) > 0.06: return None      # never further than the hoop can go
        self.prev = (a, b)
        return a, b


def smooth(track):
    """track: list of (a, b) or None per frame -> list of 2x3 warps for the paint."""
    n = len(track); A = np.zeros((n, 2)); have = np.array([t is not None for t in track])
    if have.any():
        idx = np.where(have)[0]
        for k in range(2):
            A[:, k] = np.interp(np.arange(n), idx, [track[i][k] for i in idx])
    from scipy.ndimage import median_filter, gaussian_filter1d
    A = gaussian_filter1d(median_filter(A, size=(9, 1), mode='nearest'), 1.5, axis=0, mode='nearest')
    return [warp(a, b) for a, b in A], int((~have).sum())


def warp(a, b):
    th = np.arctan(b); c, s = np.cos(th), np.sin(th)
    return np.float32([[c, -s, CX - c * CX + s * CY], [s, c, CY - s * CX - c * CY + a]])
