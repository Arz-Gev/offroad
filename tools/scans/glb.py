import paths
import json,numpy as np,os,glob
CT={5120:np.int8,5121:np.uint8,5122:np.int16,5123:np.uint16,5125:np.uint32,5126:np.float32}
NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}
class G:
  def __init__(s,m):
    f=glob.glob(f'{m}/*.gltf')[0]; s.d=os.path.dirname(f); s.g=json.load(open(f)); s.b=[np.memmap(os.path.join(s.d,b['uri']),mode='r') for b in s.g['buffers']]
  def acc(s,i):
    a=s.g['accessors'][i]; v=s.g['bufferViews'][a['bufferView']]; o=v.get('byteOffset',0)+a.get('byteOffset',0); t=CT[a['componentType']]; n=NC[a['type']]; st=v.get('byteStride',0); sz=np.dtype(t).itemsize*n
    if st and st!=sz:
      r=np.asarray(s.b[v['buffer']][o:o+st*a['count']]); r=np.lib.stride_tricks.as_strided(r,(a['count'],sz),(st,1)).copy().view(t).reshape(-1,n)
    else: r=np.frombuffer(s.b[v['buffer']][o:o+sz*a['count']].tobytes(),t).reshape(-1,n)
    return r
  def prims(s):
    for n in s.g['nodes']:
      if 'mesh' not in n: continue
      for p in s.g['meshes'][n['mesh']]['primitives']:
        yield n.get('name'),s.g['materials'][p['material']]['name'],s.acc(p['attributes']['POSITION']),s.acc(p['attributes']['NORMAL']),(s.acc(p['attributes']['TEXCOORD_0']) if 'TEXCOORD_0' in p['attributes'] else np.zeros((s.g['accessors'][p['attributes']['POSITION']]['count'],2),np.float32)),s.acc(p['indices']).reshape(-1,3).astype(np.int64)
