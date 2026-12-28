import paths
import os,pickle,numpy as np,json,struct,sys
from PIL import Image
S=lambda a: np.where(a<=0.04045,a/12.92,((a+0.055)/1.055)**2.4)
U=lambda l: np.where(l<=0.0031308,l*12.92,1.055*np.maximum(l,0)**(1/2.4)-0.055)
W,H=2048,3072
TARGET={'fir_tree_01':(0.050,0.076,0.034),'pine_tree_01':(0.072,0.094,0.046)}
atlasC=np.zeros((H,W,3),np.float64); atlasA=np.zeros((H,W)); 
def load(n):
  c=np.asarray(Image.open(f'out/{n}_0.png').convert('RGBA')).astype(np.float64)/255
  m=np.asarray(Image.open(f'out/{n}_1.png').convert('RGBA')).astype(np.float64)/255
  return S(c[...,:3]),c[...,3],m[...,:3]*2-1
def resize(C,A,w,h):
  P=np.dstack([C*A[...,None],A]).astype(np.float32)
  o=np.dstack([np.asarray(Image.fromarray(P[...,k],'F').resize((w,h),Image.BOX if P.shape[0]>=2*h else Image.LANCZOS)) for k in range(4)])
  a=np.clip(o[...,3],0,1); return np.clip(o[...,:3]/np.maximum(a,1e-4)[...,None],0,1),a
cells=[];topn=0;siden=0;stats={}
models=['fir_tree_01','pine_tree_01'];DD={m:pickle.load(open(m+'.f.pkl','rb')) for m in models}
gain={}
for m in models:
  num=np.zeros(3);den=0
  for j in range(7):
    for s in('top','side'):
      C,A,N=load(f'{m}_{j}_{s}'); w=A*(0.72+0.28*np.clip(N[...,2],0,1)); num+=(C*w[...,None]).sum((0,1)); den+=A.sum()
  mean=num/den; gain[m]=np.array(TARGET[m])/mean; print(m,'mean',mean.round(4),'gain',gain[m].round(3))
proto=[]
for mi,m in enumerate(models):
  for j,q in enumerate(DD[m]['protos']):
    e=dict(m=mi); F0=np.array(q['F']); E0=(F0@q['P'].T).T; kk=E0[:,1]<E0[:,1].min()+0.02; o0=E0[kk].mean(0); q['O']=F0.T@o0
    lo,hi=np.array(q['lo']),np.array(q['hi']); E=max(hi[0]-lo[0],hi[1]-lo[1])*1.03; cx=(lo[0]+hi[0])/2; cy=(lo[1]+hi[1])/2; cz=(lo[2]+hi[2])/2
    for s,CW in(('top',512),('side',256)):
      C,A,N=load(f'{m}_{j}_{s}'); C=np.clip(C*gain[m]*(0.72+0.28*np.clip(N[...,2],0,1))[...,None],0,1)
      ys,xs=np.where(A>0.3); x0,x1,y0,y1=xs.min(),xs.max()+1,ys.min(),ys.max()+1
      px=E/1024
      k=min((CW-12)/(x1-x0),(512-12)/(y1-y0)); w=max(1,round((x1-x0)*k)); h=max(1,round((y1-y0)*k))
      c,a=resize(C[y0:y1,x0:x1],A[y0:y1,x0:x1],w,h)
      if s=='top': X=(topn%4)*512; Y=(topn//4)*512; topn+=1; 
      else:
        t=siden; siden+=1; X=1024+t*256 if t<4 else ((t-4)%8)*256; Y=3*512 if t<4 else (4+(t-4)//8)*512
      ox=X+(CW-w)//2; oy=Y+(512-h)//2
      atlasC[oy:oy+h,ox:ox+w]=c; atlasA[oy:oy+h,ox:ox+w]=a
      half=E/2
      ua=-half+x0*px; ub=-half+x1*px; va=half-y1*px; vb=half-y0*px
      ccx,ccy,ccz=cx-o0[0],cy-o0[1],cz-o0[2]
      if s=='top': r=[ccx+ua,ccx+ub,ccy+va,ccy+vb,ccz]
      else: r=[ccz+ua,ccz+ub,ccy+va,ccy+vb,ccx]
      e[s]=dict(px=[ox,oy,w,h],r=[round(float(v),4) for v in r])
      e.setdefault('cells',[]).append([X,Y,CW,512])
    proto.append(e)
rgb=(np.clip(U(atlasC),0,1)*255+.5).astype(np.uint8)
from scipy import ndimage
idx=ndimage.distance_transform_edt(atlasA<0.02,return_distances=False,return_indices=True); rgb=rgb[idx[0],idx[1]]
im=Image.fromarray(np.dstack([rgb,(atlasA*255+.5).astype(np.uint8)]),'RGBA'); im.save(os.path.join(paths.PUBLIC, 'trees', 'conifers.webp'),quality=88,alpha_quality=92,method=5,exact=True)
def quat(M):
  from scipy.spatial.transform import Rotation as Ro
  return Ro.from_matrix(M).as_quat()
def comps(P,I):
  import scipy.sparse as sp, scipy.sparse.csgraph as cg
  J=I.reshape(-1,3);n=len(P);g=sp.coo_matrix((np.ones(len(J)*2),(np.r_[J[:,0],J[:,1]],np.r_[J[:,1],J[:,2]])),shape=(n,n)); c,l=cg.connected_components(g,False)
  return [np.where(l==i)[0] for i in range(c)]
trees=[];blob=bytearray()
def put(a,t):
  o=len(blob); blob.extend(np.asarray(a).astype(t).tobytes()); 
  while len(blob)%4: blob.append(0)
  return o
for mi,m in enumerate(models):
  for name,T in DD[m]['trees'].items():
    tr=[w for w in T['wood'] if 'trunk' in w[0]][0]; bk=[w for w in T['wood'] if w[0].endswith('bark')][0]
    P=tr[1]; ymin=P[:,1].min(); top=P[:,1].max()
    ground=0.0
    line=[]
    for y in np.linspace(max(ground,ymin),top,26):
      s=P[np.abs(P[:,1]-y)<0.12]
      if len(s)<8: continue
      c=np.median(s[:,[0,2]],0); r=np.median(np.hypot(s[:,0]-c[0],s[:,2]-c[1])); 
      for _ in range(3):
        d=np.hypot(s[:,0]-c[0],s[:,2]-c[1]); k=d<r*1.6; c=(s[k][:,[0,2]].max(0)+s[k][:,[0,2]].min(0))/2; r=np.median(np.hypot(s[k][:,0]-c[0],s[k][:,2]-c[1]))
      line.append([c[0],y,c[1],r])
    line=np.array(line); base=np.array([line[0,0],0,line[0,2]])
    br=[]
    for ids in comps(bk[1],bk[4]):
      v=bk[1][ids]; n=len(v); k=5 if n%5==0 and n>=20 else 3
      if n%k: continue
      Q=v.reshape(-1,k,3); c=Q.mean(1); r=np.linalg.norm(Q-c[:,None],axis=2).mean(1); L=np.linalg.norm(np.diff(c,axis=0),axis=1).sum()
      if r[0]<r[-1]: c,r=c[::-1],r[::-1]
      m_=5 if k==5 else 3; s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(c,axis=0),axis=1))]; q=np.linspace(0,s[-1],m_)
      br.append(np.c_[np.stack([np.interp(q,s,c[:,a]) for a in range(3)],1)-base,np.interp(q,s,r)])
    big=[b for b in br if len(b)==5]; small=[b for b in br if len(b)==3]
    tw=[];ax=[]
    for (k,sc,R,t) in T['inst']:
      F=DD[m]['protos'][k]['F']; M=(R@F.T); 
      tw.append(np.r_[t+sc*(R@DD[m]['protos'][k]['O'])-base,sc]); ax.append(np.r_[k+mi*7,quat(M)])
    tw=np.array(tw);ax=np.array(ax); top=line[-1,1]; top=max(top,np.percentile(tw[:,1],99.8))
    trees.append(dict(name=name,height=round(float(top),2),n=len(tw),big=len(big),small=len(small),line=(line-np.r_[base,0]).round(3).tolist(),
      twig=put(np.c_[tw[:,:3]*1000,tw[:,3]*10000].round(),np.int16),turn=put((ax[:,1:]*32767).round(),np.int16),kind=put(ax[:,0],np.uint8),
      bigAt=put(np.array(big)*1000,np.int16),smallAt=put((np.array(small)*[1000,1000,1000,10000]).round() if small else [],np.int16)))
    print(name,'H',top.round(1),'trunk r',line[[0,3,12,-1],3].round(3),'big',len(big),'small',len(small),'r big',np.array(big)[:,0,3].mean().round(3),'r small',np.array(small)[:,0,3].mean().round(4))
D=pickle.load(open('tree_small_02.pkl','rb')); pts=np.array([sc*(R@D['protos'][k]['P'].mean(0))+t for T in D['trees'].values() for (k,sc,R,t) in T['inst']])
pts=pts[pts[:,1]>np.percentile(pts[:,1],2)]; c=np.array([np.median(pts[:,0]),pts[:,1].min(),np.median(pts[:,2])]); pts=(pts-c)/np.array([1.9,np.ptp(pts[:,1]),1.9])
crown=dict(n=len(pts),at=put((np.clip(pts,-1.27,1.27)*100).round(),np.int8))
head=dict(w=W,h=H,protos=proto,trees=trees,crown=crown); hj=json.dumps(head,separators=(',',':')).encode(); hj+=b' '*((4-len(hj)%4)%4)
open(os.path.join(paths.PUBLIC, 'trees', 'conifers.bin'),'wb').write(struct.pack('<I',len(hj))+hj+bytes(blob)); print('bin',len(hj),len(blob))
