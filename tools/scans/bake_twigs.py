import paths
import pickle,numpy as np,sys,json,subprocess,os,urllib.request
def post(js,port=7100):
  return urllib.request.urlopen(urllib.request.Request(f'http://127.0.0.1:{port}/eval',data=js.encode()),timeout=600).read().decode()
def frames(D):
  protos=D['protos']; out=[]
  for j,q in enumerate(protos):
    P=q['P']; c=P.mean(0); w,v=np.linalg.eigh(np.cov((P-c).T)); ax=v[:,2]; nr=v[:,0]
    s=0.; up=0.
    for T in D['trees'].values():
      for (k,sc,R,t) in T['inst']:
        if k!=j: continue
        o=R@c*sc+t; rad=np.array([o[0],0,o[2]]); rad/=np.linalg.norm(rad)+1e-6; s+=(R@ax)@rad+0.3*(R@ax)[1]; up+=(R@nr)[1]
    if s<0: ax=-ax
    if up<0: nr=-nr
    x=np.cross(ax,nr); F=np.stack([x,ax,nr]); q['F']=F; E=(F@P.T).T; q['lo']=E.min(0); q['hi']=E.max(0); out.append(F)
  return out
def dump(q,name):
  d=f'tmp/{name}'; os.makedirs(d,exist_ok=True)
  q['P'].astype(np.float32).tofile(d+'/p'); q['N'].astype(np.float32).tofile(d+'/n'); q['U'].astype(np.float32).tofile(d+'/u'); q['I'].astype(np.uint32).tofile(d+'/i')
  return {k:f'/tmp/{name}/{k}' for k in 'pnui'}
def m4(F): M=np.eye(4); M[:3,:3]=F; return M.T.reshape(-1).tolist()
def bake(name,meshes,F,x0,y0,w,h,W,H,modes=(0,1)):
  return post('return await bake('+json.dumps(dict(name=name,meshes=meshes,frame=m4(F),x0=float(x0),y0=float(y0),w=float(w),h=float(h),W=W,H=H,modes=list(modes)))+')')
if __name__=='__main__':
  m,twig=sys.argv[1],sys.argv[2]; al=len(sys.argv)>3; D=pickle.load(open(f'{m}.pkl','rb')); frames(D)
  tx=f'/{m}/textures/{m}_{twig}'; S=1024
  for j,q in enumerate(D['protos']):
    b=dump(q,f'{m}_{j}'); b.update(d=tx+'_diff_2k.jpg',nt=tx+'_nor_gl_2k.jpg') if not al else b.update(d=f'/{m}/leaves_diff.jpg',a=f'/{m}/leaves_alpha.jpg',cut=.4)
    lo,hi=q['lo'],q['hi']; e=max(hi[0]-lo[0],hi[1]-lo[1])*1.03; cx=(lo[0]+hi[0])/2; cy=(lo[1]+hi[1])/2
    print(j,(hi-lo).round(2),bake(f'{m}_{j}_top',[b],q['F'],cx-e/2,cy-e/2,e,e,S,S))
    G=np.stack([q['F'][2],q['F'][1],-q['F'][0]]); cz=(lo[2]+hi[2])/2
    bake(f'{m}_{j}_side',[b],G,cz-e/2,cy-e/2,e,e,S,S)
  pickle.dump(D,open(f'{m}.f.pkl','wb'),4)
