import sys,glob,os,numpy as np
from PIL import Image
from skimage import color
pool=sorted(glob.glob('/private/tmp/claude-501/s/434656783109/scratchpad/refs/ref*.png'))
def lab(p): return color.rgb2lab(np.asarray(Image.open(p).convert('RGB').resize((480,270)))/255.0).reshape(-1,3)
P=np.array([np.r_[l.mean(0),l.std(0)] for l in map(lab,pool)])
def demagenta(L):
    a,b=L[...,1],L[...,2]; h=np.degrees(np.arctan2(b,a)); c=np.hypot(a,b)
    # magenta/pink hues ~ -60..10 deg -> pull toward red ~30 deg
    w=np.clip(1-np.abs(h+20)/45,0,1)*np.clip(c/15,0,1)
    h2=h+w*(42-h); L=L.copy(); L[...,1]=c*np.cos(np.radians(h2)); L[...,2]=c*np.sin(np.radians(h2)); return L
def grade(src,out,strength=0.9,k=3):
    im=np.asarray(Image.open(src).convert('RGB'))/255.0
    L=demagenta(color.rgb2lab(im)); f=L.reshape(-1,3); m,s=f.mean(0),f.std(0)
    idx=np.argsort(np.linalg.norm(P[:,:3]-m,axis=1))[:k]
    rm=P[idx,:3].mean(0); rs=P[idx,3:].mean(0)
    t=(L-m)/(s+1e-6)*rs+rm; t=L*(1-strength)+t*strength; t[...,1:]*=1.15
    Image.fromarray((np.clip(color.lab2rgb(t),0,1)*255).astype(np.uint8)).save(out)
for src in sys.argv[2:]: grade(src,os.path.join(sys.argv[1],os.path.basename(src)))
print(len(pool),'refs; graded',len(sys.argv)-2)
