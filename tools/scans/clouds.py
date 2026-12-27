import paths
import os
import OpenEXR,numpy as np
from PIL import Image
from scipy import ndimage
f=OpenEXR.File('sky48.exr'); ch=f.channels(); print({k:v.pixels.shape for k,v in ch.items()})
a=ch['RGB'].pixels if 'RGB' in ch else (ch['RGBA'].pixels[...,:3] if 'RGBA' in ch else np.dstack([ch[c].pixels for c in 'RGB']))
a=a.astype(np.float32); np.save('sky48.npy',a); H,W,_=a.shape; print(a.shape,a.max((0,1)))
l=a.mean(2); s=np.unravel_index(np.argmax(ndimage.uniform_filter(np.minimum(l,1e3),9)),l.shape); print('sun px',s,'elev',90-180*(s[0]+.5)/H,'az',360*(s[1]+.5)/W)
a=np.load('sky48.npy'); H,W,_=a.shape; a=a[:H//2+8]
h=a.shape[0]; el=np.radians(90-180*(np.arange(h)+.5)/H)[:,None]; az=2*np.pi*(np.arange(W)+.5)/W
sun=(np.radians(47.86),np.radians(214.23))
mu=np.sin(el)*np.sin(sun[0])+np.cos(el)*np.cos(sun[0])*np.cos(az-sun[1])
R,G,B=[a[...,i] for i in range(3)]
rho=R/np.maximum(B,1e-5)
step=8; sel=slice(None,None,step)
r=rho[sel,sel]; E=np.broadcast_to(el,mu.shape)[sel,sel]; M=mu[sel,sel]; L=np.log(np.maximum(a[sel,sel],1e-5))
print('rho pct',np.percentile(r,[1,5,20,50,80,95]).round(3))
def feats(E,M):
  s=np.sin(np.clip(E,0.01,None)); g=np.arccos(np.clip(M,-1,1)); air=1/(s+0.12)
  return np.stack([np.ones_like(s),s,s*s,air,np.exp(-3*g),np.exp(-8*g),M,M*M,s*M],-1)
F=feats(E,M); mask=(r<np.percentile(r,30))
mask=np.zeros_like(r,bool)
for i in range(0,r.shape[0],6):
  for j in range(0,r.shape[1],32):
    b=r[i:i+6,j:j+32]; t=np.percentile(b,15); mask[i:i+6,j:j+32]=(b<=t)&(t<0.62)
for it in range(6):
  co=[np.linalg.lstsq(F[mask],L[...,k][mask],rcond=None)[0] for k in range(3)]
  S=np.exp(np.stack([F@c for c in co],-1)); rs=S[...,0]/S[...,2]; mask=(r<rs*1.06)&(r<0.7)
print('fit px',mask.sum(),'sky ratio range',np.percentile(rs,[5,50,95]).round(3))
FF=feats(np.broadcast_to(el,mu.shape),mu); S=np.exp(np.stack([FF@c for c in co],-1)).astype(np.float32); del FF
kb=1.13
sm=lambda x,q: ndimage.gaussian_filter(x.astype(np.float32),q,mode=('nearest','wrap'))
def small(x): return x[::4,::4]
def big(x): return np.asarray(Image.fromarray(x.astype(np.float32),'F').resize((W,h),Image.BICUBIC))
for it in range(2):
  rs2=S[...,0]/S[...,2]; m=small((rho<rs2*(1.10 if it==0 else 1.05))&(rho<0.6)).astype(np.float32); m=ndimage.minimum_filter(m,3)
  f=[]
  for c in range(3):
    q=small(a[...,c]/S[...,c]); n=np.full_like(q,np.median(q[m>0])); wt=np.full_like(q,1e-4)
    for g_ in (160,60,25,10): w_=sm(m,g_); n=(n*0.05+sm(q*m,g_))/(w_+0.05)
    f.append(big(n))
  S=S*np.clip(np.stack(f,-1),.75,1.3).astype(np.float32)
al=1-(B-kb*R)/np.maximum(S[...,2]-kb*S[...,0],1e-3); al=np.clip((al-0.04)/0.72,0,1); al=ndimage.gaussian_filter(al,0.6)
lum=a@np.array([.2126,.7152,.0722],np.float32); Sl=S@np.array([.2126,.7152,.0722],np.float32)
g=np.degrees(np.arccos(np.clip(mu,-1,1))); al=al*np.clip((g-1)/7,0,1); al=al[:H//2]*np.clip((np.degrees(el[:H//2])-0.5)/3.5,0,1)
Lc=np.maximum((lum[:H//2]-(1-al)*Sl[:H//2])/np.maximum(al,.08),0)
print('alpha pct',np.percentile(al,[5,50,80,95]).round(3),'Lc',np.percentile(Lc[al>.8],[1,5,25,50,75,95,99]).round(2))
Lb=np.where(al>0.85,Lc,0); w=(al>0.85).astype(np.float32)
f1=sm(Lb,7)/np.maximum(sm(w,7),1e-3); w1=np.clip(sm(w,7)/.02,0,1); f2=sm(Lb,40)/np.maximum(sm(w,40),1e-3); w2=np.clip(sm(w,40)/.002,0,1); fill=f1*w1+(1-w1)*(f2*w2+.6*(1-w2)); k=np.clip((al-0.3)/0.45,0,1); L=np.where(fill>0,fill,0.6)*(1-k)+Lc*k
L=np.clip(L,0,4); v=(np.sqrt(L/4)*255+.5).astype(np.uint8); A=(np.clip(al,0,1)*255+.5).astype(np.uint8)
im=Image.fromarray(np.dstack([v,v,v,A]),'RGBA'); im.save(os.path.join(paths.PUBLIC, 'sky', 'cumulus.webp'),quality=88,alpha_quality=92,method=5,exact=True)
