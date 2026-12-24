# Halo decals for the onboard edit: wordmark along the right arm, JP mark on top, #88 on the centre pillar, EST. 2026.
# Laid out in the reference frame (the 'halo' block of a config), moved with the halo tracking and hidden under the driver's white gloves.
import sys, numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont
from scipy.spatial import cKDTree
import os
HERE=os.path.dirname(os.path.abspath(__file__)); FD=HERE+'/fonts/'
W,H=1280,720
def font(n,s): return ImageFont.truetype(FD+n,s)

def text_img(text, fnt, track=0, pad=4):
    d=ImageDraw.Draw(Image.new('L',(1,1)))
    w=int(sum(d.textlength(c,font=fnt)+track for c in text)-track)+2*pad
    a,b=fnt.getmetrics(); im=Image.new('L',(w,a+b+2*pad),0); dr=ImageDraw.Draw(im); x=pad
    for c in text: dr.text((x,pad),c,font=fnt,fill=255); x+=dr.textlength(c,font=fnt)+track
    bb=im.getbbox(); return np.array(im.crop((0,bb[1]-1,w,bb[3]+1))).astype(np.float32)/255

def along_curve(strip, pts, s0, k0, k1, n_off, SS=4):
    """Lay a flat strip (rendered at SS x) along polyline pts starting at arc length s0 (frame px).
    Scale grows linearly k0->k1 over the curve (perspective). n_off: offset of strip centre toward the outer edge."""
    P=np.array(pts,float)
    # smooth dense centreline
    t=np.linspace(0,1,len(P)); tt=np.linspace(0,1,800)
    cx=np.polyval(np.polyfit(t,P[:,0],3),tt); cy=np.polyval(np.polyfit(t,P[:,1],3),tt)
    C=np.stack([cx,cy],1); seg=np.r_[0,np.cumsum(np.hypot(*np.diff(C,axis=0).T))]; L=seg[-1]
    T=np.gradient(C,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True); N=np.stack([T[:,1],-T[:,0]],1)  # toward outer (up-right)
    k=k0+(k1-k0)*seg/L
    # flat coordinate u along the strip: integral of 1/k from s0
    u=np.r_[0,np.cumsum(np.diff(seg)/k[1:])]; u-=np.interp(s0,seg,u)
    hs,ws=strip.shape; hf=hs/SS; wf=ws/SS
    tree=cKDTree(C)
    yy,xx=np.mgrid[0:H,0:W]; Q=np.stack([xx.ravel(),yy.ravel()],1).astype(float)
    d,i=tree.query(Q,distance_upper_bound=60)
    ok=np.isfinite(d); i=np.where(ok,i,0)
    n=((Q-C[i])*N[i]).sum(1)-n_off
    U=u[i]*SS; V=(hf/2-n/k[i])*SS
    U[~ok]=-1e4; V[~ok]=-1e4
    out=cv2.remap(strip,U.reshape(H,W).astype(np.float32),V.reshape(H,W).astype(np.float32),cv2.INTER_LINEAR,borderValue=0)
    return out, np.interp(s0+0,seg,seg), L, (seg,u,k)

def build(cfg):
    A=np.zeros((H,W),np.float32); SS=4
    hz=cfg['halo']; arm=hz['arm']
    # 1 wordmark along the right arm
    wm=text_img(hz.get('wordmark','JP Motorsport Journal'),font('DMSerifDisplay-Regular.ttf',int(hz['wm_px']*SS)),track=0.4*SS)
    w1,_,L,(seg,u,k)=along_curve(wm,arm,hz['wm_s0'],hz['k'][0],hz['k'][1],hz.get('n_off',0),SS)
    A=np.maximum(A,w1)
    # where the wordmark ends (frame arc length) -> EST. 2026 right after it
    u_end=u[np.searchsorted(seg,hz['wm_s0'])]+wm.shape[1]/SS
    s_end=np.interp(u_end,u,seg)
    est=text_img('EST. 2026',font('IBMPlexMono-Medium.ttf',int(hz['est_px']*SS)),track=0.8*SS)
    w2,*_=along_curve(est,arm,s_end+hz['gap'],hz['k'][0],hz['k'][1],hz.get('n_off',0),SS)
    A=np.maximum(A,w2)
    # 2 JP monogram on the upper surface, centre
    mk=cv2.imread(os.path.join(HERE,hz['mark']),cv2.IMREAD_UNCHANGED)[...,3].astype(np.float32)/255
    bb=cv2.boundingRect((mk>0.05).astype(np.uint8)); mk=mk[bb[1]:bb[1]+bb[3],bb[0]:bb[0]+bb[2]]
    mh=hz['mono_px']; mw=mk.shape[1]*mh/mk.shape[0]*hz.get('mono_squash',1.0)
    mkr=cv2.resize(mk,(int(round(mw)),int(round(mh))),interpolation=cv2.INTER_AREA)
    x,y=int(round(hz['mono'][0]-mkr.shape[1]/2)),int(round(hz['mono'][1]-mkr.shape[0]/2))
    A[y:y+mkr.shape[0],x:x+mkr.shape[1]]=np.maximum(A[y:y+mkr.shape[0],x:x+mkr.shape[1]],mkr)
    # 3 #88 on the front section (centre pillar)
    nb=text_img('#88',font('IBMPlexMono-Medium.ttf',int(hz['num_px']*SS)),track=0)
    nb=cv2.resize(nb,(int(nb.shape[1]/SS),int(nb.shape[0]/SS)),interpolation=cv2.INTER_AREA)
    if hz.get('num_vertical'): nb=cv2.rotate(nb,cv2.ROTATE_90_CLOCKWISE)
    x,y=int(round(hz['num'][0]-nb.shape[1]/2)),int(round(hz['num'][1]-nb.shape[0]/2))
    A[y:y+nb.shape[0],x:x+nb.shape[1]]=np.maximum(A[y:y+nb.shape[0],x:x+nb.shape[1]],nb)
    A=cv2.GaussianBlur(A,(0,0),0.45)
    return A

def apply(fr,A,dx=0,dy=0,op=0.88,dark=185):
    M=np.float32([[1,0,dx],[0,1,dy]]); a=cv2.warpAffine(A,M,(W,H))
    g=cv2.cvtColor(fr,cv2.COLOR_BGR2GRAY).astype(np.float32)
    on=np.clip((dark-g)/40,0,1)            # only on the dark halo paint: hands/gloves in front hide it
    on=cv2.GaussianBlur(on,(0,0),0.8)
    a=(a*on*op)[...,None]
    return (fr*(1-a)+236*a).astype(np.uint8)
