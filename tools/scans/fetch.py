import paths
import json,sys,os,urllib.request,concurrent.futures as cf
m,res=sys.argv[1],sys.argv[2]; pat=sys.argv[3] if len(sys.argv)>3 else ''
f=f'f_{m}.json'
UA={'User-Agent':'Mozilla/5.0'}
if not os.path.exists(f): open(f,'wb').write(urllib.request.urlopen(urllib.request.Request(f'https://api.polyhaven.com/files/{m}',headers=UA)).read())
d=json.load(open(f)); g=d['gltf'][res]['gltf']
files=[(g['url'],g['url'].split('/')[-1])]+[(v['url'],k) for k,v in g['include'].items() if pat in k or k.endswith('.bin')]
def go(a):
  u,k=a; p=os.path.join(m,k); os.makedirs(os.path.dirname(p),exist_ok=True)
  if os.path.exists(p): return k
  with urllib.request.urlopen(urllib.request.Request(u,headers=UA)) as r, open(p+'.part','wb') as o:
    while (b:=r.read(1<<20)): o.write(b)
  os.rename(p+'.part',p); return f'{k} {os.path.getsize(p)/1e6:.1f}MB'
with cf.ThreadPoolExecutor(6) as ex:
  for r in ex.map(go,files): print(r)
