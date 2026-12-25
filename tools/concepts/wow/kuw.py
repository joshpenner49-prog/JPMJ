import cv2, numpy as np, sys
def kuwahara(img, r=6):
    f = img.astype(np.float32) / 255.0
    k = r + 1
    means, vars_ = [], []
    for ax, ay in [(r, r), (0, r), (r, 0), (0, 0)]:   # anchors pick the quadrant
        m = cv2.blur(f, (k, k), anchor=(ax, ay), borderType=cv2.BORDER_REFLECT)
        m2 = cv2.blur(f * f, (k, k), anchor=(ax, ay), borderType=cv2.BORDER_REFLECT)
        means.append(m); vars_.append((m2 - m * m).sum(2))
    v = np.stack(vars_); idx = v.argmin(0)
    out = np.choose(idx[..., None].repeat(3, 2), np.stack(means))
    return out
def paint(img):
    a = kuwahara(img, 7); a = kuwahara((a * 255).astype(np.uint8), 4)
    hsv = cv2.cvtColor((a * 255).astype(np.uint8), cv2.COLOR_BGR2HSV).astype(np.float32)
    hsv[..., 1] *= 1.18; hsv[..., 2] = np.clip(hsv[..., 2] * 1.04, 0, 255)
    o = cv2.cvtColor(np.clip(hsv, 0, 255).astype(np.uint8), cv2.COLOR_HSV2BGR).astype(np.float32)
    # canvas weave
    h, w = o.shape[:2]; rng = np.random.default_rng(1); n = rng.normal(0, 1, (h // 2, w // 2)).astype(np.float32)
    n = cv2.resize(cv2.GaussianBlur(n, (0, 0), .7), (w, h)); o += n[..., None] * 5
    return np.clip(o, 0, 255).astype(np.uint8)
if __name__ == "__main__":
    for p in sys.argv[1:]:
        im = cv2.imread(p); cv2.imwrite(p.replace('.png', '-p.jpg'), paint(im))
