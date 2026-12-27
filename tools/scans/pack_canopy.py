import paths
import os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as gf
c=np.asarray(Image.open('out/canopy_0.png').convert('RGBA')).astype(np.float32)/255; h=np.asarray(Image.open('out/canopy_1.png').convert('RGBA')).astype(np.float32)/255
a=c[...,3:4]; col=c[...,:3]; S=lambda x: np.where(x<=.04045,x/12.92,((x+.055)/1.055)**2.4)
lin=col
g=np.array([.030,.036,.018]); ht=h[...,0]*h[...,3]
H1=np.clip(ht,0,1); ao=np.clip(0.35+1.0*np.clip((H1-gf(H1,22,mode='wrap'))*4+.45,0,1),0.25,1.25)
o=(lin*a+g*(1-a))*ao[...,None]
def ds(x): return x.reshape(1024,2,1024,2,-1).mean((1,3))
o=ds(o); H2=ds(H1[...,None])[...,0]; m=o.mean((0,1)); print('mean',m.round(4),'cover',a.mean())
o*=np.array([.030,.041,.020])/m; H3=(H2-np.percentile(H2,.5))/(np.percentile(H2,99.5)-np.percentile(H2,.5)); H3=np.clip(H3,0,1)
sm=gf(H3,1.0,mode='wrap'); px=1024/128.; gx=(np.roll(sm,-1,1)-np.roll(sm,1,1))/2*20*px; gz=(np.roll(sm,-1,0)-np.roll(sm,1,0))/2*20*px
n=np.dstack([-gx*.25,gz*.25,np.ones_like(gx)]); n/=np.linalg.norm(n,axis=2,keepdims=True)
sR=lambda l: np.where(l<=.0031308,l*12.92,1.055*np.maximum(l,0)**(1/2.4)-.055)
rgb=(np.clip(sR(o),0,1)*255+.5).astype(np.uint8)
out=os.path.join(paths.PUBLIC,'ground','')
Image.fromarray(np.dstack([rgb,(H3*255+.5).astype(np.uint8)]),'RGBA').save(out+'canopy-a.avif',quality=62,subsampling='4:2:0',speed=4)
Image.fromarray(((n*.5+.5)*255+.5).astype(np.uint8)).save(out+'canopy-n.avif',quality=58,subsampling='4:4:4',speed=4)
