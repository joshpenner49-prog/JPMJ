# Measures how the scene turns, frame by frame (phase correlation above the halo), so each corner's turn-in can be found.
#   python3 tools/onboard/corners_flow.py clip.mp4  -> flow.npy (time, dx px, response)
import cv2, numpy as np, sys
F=sys.argv[1]
cap=cv2.VideoCapture(F); fps=cap.get(cv2.CAP_PROP_FPS)
prev=None; out=[]; small=[]; T=[]; i=0
while True:
    ok,fr=cap.read()
    if not ok: break
    i+=1; ts=cap.get(cv2.CAP_PROP_POS_MSEC)/1000
    if i%2: continue           # 30 fps
    g=cv2.cvtColor(cv2.resize(fr,(320,180)),cv2.COLOR_BGR2GRAY).astype(np.float32)
    small.append(g.astype(np.uint8)); T.append(ts)
    top=g[20:85]                # above the halo: sky, lights, buildings
    if prev is not None:
        (dx,dy),r=cv2.phaseCorrelate(prev,top)
        out.append((ts,dx,r))
    prev=top
np.save('flow.npy',np.array(out)); np.save("small.npy",np.array(small)); np.save("T.npy",np.array(T))
print(len(out),fps)
