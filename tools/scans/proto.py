import numpy as np
from split import *
def uvh(U):
  k=np.round(U*1e5).astype(np.int64); return k[:,0]*1000003+k[:,1]
def decompose(P,h,protos,maxn=10**9):
  s=0; n=len(P); out=[]
  while s<n:
    hit=None
    for j,q in sorted(enumerate(protos),key=lambda x:-len(x[1]['h'])):
      L=len(q['h'])
      if s+L<=n and h[s]==q['h'][0] and h[s+L-1]==q['h'][-1] and np.array_equal(h[s:s+L],q['h']):
        sc,R,t,er=kab(q['P'],P[s:s+L])
        if er.max()<4e-3*max(1,sc): hit=(j,sc,R,t); break
    if hit is None:
      w=h[s:s+40]; c=s+1+np.where(h[s+1:]==w[0])[0]; c=[i for i in c[:4000] if i+40<=n and np.array_equal(h[i:i+40],w)]
      best=None
      for i in c[:12]:
        m=min(n-i,i-s,60000); 
        eq=np.where(h[s:s+m]!=h[i:i+m])[0]; m=eq[0] if len(eq) else m
        sc,R,t,er=kab(P[s:s+40],P[i:i+40]); full=np.linalg.norm((sc*(R@P[s:s+m].T).T+t)-P[i:i+m],axis=1); bad=np.where(full>3e-3)[0]; L=bad[0] if len(bad) else m
        sc,R,t,er=kab(P[s:s+L],P[i:i+L]); full=np.linalg.norm((sc*(R@P[s:s+m].T).T+t)-P[i:i+m],axis=1); bad=np.where(full>3e-3)[0]; L=bad[0] if len(bad) else m
        if best is None or L<best: best=L
      if best is None or best<20:
        out.append((-1,1,None,None,s)); s+=1; continue
      protos.append(dict(P=P[s:s+best].copy(),h=h[s:s+best].copy())); continue
    j,sc,R,t=hit; out.append((j,float(sc),R,t,s)); s+=len(protos[j]['h'])
    if len(out)>maxn: break
  return out
