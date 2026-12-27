import paths
import numpy as np, sys, pickle
from glb import G
from proto import *
m,twigmat=sys.argv[1],sys.argv[2]; g=G(m); protos=[]; trees={}
for name,mat,P,N,U,I in g.prims():
  T=trees.setdefault(name,{'inst':[], 'wood':[]})
  if twigmat in mat:
    o=decompose(P,uvh(U),protos)
    for j,q in enumerate(protos):
      if 'N' in q: continue
      s=[x for x in o if x[0]==j]
      if not s: continue
      s0=s[0][4]; L=len(q['h']); a=(I>=s0).all(1)&(I<s0+L).all(1); q['N']=N[s0:s0+L].copy(); q['U']=U[s0:s0+L].copy(); q['P']=P[s0:s0+L].copy(); q['I']=I[a]-s0
    for x in o:
      if x[0]<0: continue
      q=protos[x[0]]; sc,R,t,er=kab(q['P'],P[x[4]:x[4]+len(q['h'])]); T['inst'].append((x[0],sc,R,t))
  else: T['wood'].append((mat,P,N,U,I))
pickle.dump({'protos':protos,'trees':trees},open(f'{m}.pkl','wb'),4)
print(m,{k:len(v['inst']) for k,v in trees.items()},[len(p['I']) for p in protos])
