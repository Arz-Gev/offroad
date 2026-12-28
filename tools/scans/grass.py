import paths
import os
import numpy as np,json
from glb import G
from bake_twigs import post
rng=np.random.default_rng(7)
def load(m): return {p[0]:p for p in G(m).prims()}
M={m:load(m) for m in ['grass_medium_01','grass_medium_02','dandelion_01','celandine_01','weed_plant_02','nettle_plant','fern_02','periwinkle_plant']}
MAPS={'g1':('grass_medium_01','Diffuse','Alpha'),'g1d':('grass_medium_01','dry_diff','Alpha'),'g2':('grass_medium_02','Diffuse','Alpha'),'g2d':('grass_medium_02','dry_diff','Alpha'),'dan':('dandelion_01','Diffuse','Alpha'),'cel':('celandine_01','Diffuse','Alpha'),'weed':('weed_plant_02','Diffuse','Alpha'),'net':('nettle_plant','Diffuse','Alpha'),'fern':('fern_02','Diffuse','Alpha'),'per':('periwinkle_plant','Diffuse','opacity')}
def pick(key,sub):
  L=[p for n,p in M[MAPS[key][0]].items() if sub in n]; return L[rng.integers(len(L))]
def place(items,W,D,edge=0.35):
  out={}
  for key,sub,n,s0,s1 in items:
    for i in range(n):
      p=pick(key,sub); P=p[2]; c=P.copy(); c[:,0]-=(P[:,0].max()+P[:,0].min())/2; c[:,2]-=(P[:,2].max()+P[:,2].min())/2
      s=rng.uniform(s0,s1); a=rng.uniform(0,6.283); R=np.array([[np.cos(a),0,np.sin(a)],[0,1,0],[-np.sin(a),0,np.cos(a)]])
      half=(np.abs(c[:,[0,2]]).max())*s; lim=max(0.01,W/2-half*0.8); x=lim*(2*(i+rng.uniform(.1,.9))/n-1) if n>2 else rng.uniform(-lim,lim); z=rng.uniform(-D/2,D/2)
      Q=(R@(c*s).T).T+np.array([x,-0.008*s,z]); N=(R@p[3].T).T
      o=out.setdefault(key,[[],[],[],[],0]); o[0].append(Q);o[1].append(N);o[2].append(p[4]);o[3].append(p[5]+o[4]);o[4]+=len(Q)
  return out
def bake(name,items,W=0.76,H=0.57,D=0.22,px=(2048,1536),pitch=8):
  out=place(items,W*0.97,D); ms=[]
  for k,(P,N,U,I,_) in out.items():
    d=f'tmp/gr_{name}_{k}'; os.makedirs(d,exist_ok=True)
    np.concatenate(P).astype(np.float32).tofile(d+'/p');np.concatenate(N).astype(np.float32).tofile(d+'/n');np.concatenate(U).astype(np.float32).tofile(d+'/u');np.concatenate(I).astype(np.uint32).tofile(d+'/i')
    m,c,a=MAPS[k]; ms.append({**{q:f'/{d}/{q}' for q in 'pnui'},'d':f'/{m}/{c}.jpg','a':f'/{m}/{a}.jpg','cut':.4})
  t=np.radians(pitch); F=np.array([[1,0,0],[0,np.cos(t),-np.sin(t)],[0,np.sin(t),np.cos(t)]]); E=np.eye(4);E[:3,:3]=F
  print(name,post('window.DZ=.5; return await bake('+json.dumps(dict(name='gr_'+name,meshes=ms,frame=E.T.reshape(-1).tolist(),x0=-W/2,y0=-0.012,w=W,h=H,W=px[0],H=px[1],modes=[0,1,2]))+')'),{k:sum(len(i) for i in v[3]) for k,v in out.items()})
g='g1'; d='g1d'
SETS={
 'a0':[(g,'mid',7,1.1,1.6),(g,'large',4,1.1,1.5),(g,'small',5,1,1.5),('g2','',2,.9,1.2)],
 'a1':[(g,'mid',9,1.2,1.7),(g,'large',3,1.1,1.5),(d,'mid',1,1.1,1.4)],
 'a2':[(g,'mid',5,1.2,1.8),(g,'large',5,1.2,1.5),('g2','',4,.8,1.1),(g,'small',4,1,1.4)],
 'a3':[(g,'mid',8,1.1,1.9),(g,'tall',4,1.2,1.5),(g,'small',5,1,1.4),('weed','',2,1,1.3)],
 'b0':[(d,'mid',5,1.1,1.6),(g,'mid',4,1.1,1.5),(d,'large',3,1,1.4),(d,'small',4,1,1.4)],
 'b1':[(d,'mid',7,1.2,1.7),(d,'large',3,1,1.4),(g,'small',5,1,1.4),('g2d','',3,.8,1.1)],
 'b2':[(d,'mid',4,1.2,1.7),(d,'tall',4,1.3,1.6),(g,'mid',4,1.1,1.6),(d,'small',5,1,1.3)],
 'b3':[(d,'mid',8,1,1.5),(d,'large',4,1,1.4),('g2d','',2,.8,1.1)],
 'c0':[(g,'tall',10,1.35,1.75),(g,'mid',5,1.1,1.6),(d,'tall',2,1.3,1.6)],
 'c1':[(d,'tall',9,1.35,1.8),(g,'mid',5,1.1,1.6),(g,'tall',3,1.3,1.6)],
 'c2':[(d,'tall',13,1.2,1.8),(d,'mid',5,1.1,1.6)],
 'c3':[(g,'tall',7,1.3,1.7),('g2','',5,.9,1.3),(g,'large',3,1.1,1.5)],
 'd0':[(g,'mid',5,1,1.4),(g,'small',5,1,1.3),('dan','_a_',1,1.3,1.5),('dan','_b_',2,1.2,1.5),('dan','_c_',2,1.2,1.5)],
 'd1':[(g,'mid',5,1,1.5),(g,'small',4,1,1.3),('cel','',5,.9,1.2)],
 'd2':[(g,'mid',4,1,1.5),('weed','',7,1.2,1.8),('net','tall',4,1.4,1.9),(g,'tall',3,1.2,1.5)],
 'd3':[('fern','_a',1,.7,.8),('fern','_d',1,.7,.8),(g,'small',6,1,1.4),(g,'mid',3,1,1.3),('weed','',3,1,1.4)],
}
if __name__=='__main__':
  for k,v in SETS.items(): bake(k,v)
