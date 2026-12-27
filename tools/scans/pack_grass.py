import paths
import os
import numpy as np
from PIL import Image
from scipy import ndimage
S=lambda a: np.where(a<=0.04045,a/12.92,((a+0.055)/1.055)**2.4)
U=lambda l: np.where(l<=0.0031308,l*12.92,1.055*np.maximum(l,0)**(1/2.4)-0.055)
CW,CH=512,384; C=np.zeros((4*CH,4*CW,3)); A=np.zeros((4*CH,4*CW)); m={}
def rs(P,w,h): return np.dstack([np.asarray(Image.fromarray(P[...,k].astype(np.float32),'F').resize((w,h),Image.BOX)) for k in range(P.shape[2])])
for r,row in enumerate('abcd'):
  for c in range(4):
    a=np.asarray(Image.open(f'out/gr_{row}{c}_0.png').convert('RGBA'))/255.; n=np.asarray(Image.open(f'out/gr_{row}{c}_1.png').convert('RGBA'))[...,:3]/127.5-1; z=np.asarray(Image.open(f'out/gr_{row}{c}_2.png').convert('RGBA'))[...,0]/255.
    al=a[...,3]; col=S(a[...,:3]); d=z[al>.5]; lo,hi=np.percentile(d,[2,98]); front=1-np.clip((z-lo)/(hi-lo),0,1)
    col=col*(0.62+0.38*front)[...,None]*(0.8+0.2*np.clip(np.abs(n[...,2]),0,1))[...,None]
    P=np.dstack([col*al[...,None],al]); o=rs(P,CW,CH); aa=np.clip(o[...,3],0,1); q=o[...,:3]/np.maximum(aa,1e-4)[...,None]
    e=np.minimum(np.arange(CW),np.arange(CW)[::-1])/10.; aa=aa*np.clip(e,0,1)[None,:]; aa[:3]=0
    C[r*CH:(r+1)*CH,c*CW:(c+1)*CW]=q; A[r*CH:(r+1)*CH,c*CW:(c+1)*CW]=aa; m[row+str(c)]=((q*aa[...,None]).sum((0,1))/aa.sum())
for k,v in m.items(): print(k,v.round(4),end='  ')
G=np.mean([m['a0'],m['a1'],m['a2'],m['a3'],m['c0'],m['c3']],0); Dn=np.mean([m['b1'],m['b3'],m['c2']],0); print('\ngreen',G.round(4),'dry',Dn.round(4))
TG=np.array([0.066,0.082,0.029]); TD=np.array([0.185,0.150,0.080])
np.set_printoptions(precision=3); print('gain g',TG/G,'gain d',TD/Dn)
hue=np.clip((C[...,0]/np.maximum(C[...,1],1e-4)-0.75)/0.45,0,1)[...,None]
C=np.clip(C*(TG/G*(1-hue)+TD/Dn*hue),0,1)
rgb=(np.clip(U(C),0,1)*255+.5).astype(np.uint8); i=ndimage.distance_transform_edt(A<0.02,return_distances=False,return_indices=True); rgb=rgb[i[0],i[1]]
Image.fromarray(np.dstack([rgb,(A*255+.5).astype(np.uint8)]),'RGBA').save(os.path.join(paths.PUBLIC, 'leaves', 'grass.webp'),quality=86,alpha_quality=88,method=5,exact=True)
