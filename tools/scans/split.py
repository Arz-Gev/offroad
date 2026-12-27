import numpy as np
def kab(A,B):
  ca,cb=A.mean(0),B.mean(0); a,b=A-ca,B-cb; s=np.sqrt((b*b).sum()/max((a*a).sum(),1e-12)); u,_,vt=np.linalg.svd(a.T@b); d=np.sign(np.linalg.det(vt.T@u.T)); R=vt.T@np.diag([1,1,d])@u.T
  t=cb-s*R@ca; return s,R,t,np.abs((s*(R@A.T).T+t)-B).max(1)
