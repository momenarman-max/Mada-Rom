"""Fit an angle head using the unchanged v9 detector as the feature extractor.
The model sees neither instrumentation, reference points nor identity as input.
"""
import sys
from common import *
from learn import fit, predict, report, safe_switch
from images import plan,ids
import glove
from numpy.linalg import norm

def feature(row,j,base):
    thumb=j<21
    h=row.get('thumb' if thumb else 'hand')
    side=row['side']
    # Same-side association by v9 eligibility and proximity to the V9 joint.
    hand=[]
    for p,label in zip(h['landmarks'],h['handedness']):
        if label[0]['categoryName'].lower()==side and label[0]['score']>=.72:
            hand.append(p)
    assert len(hand)==1,(row['name'],j,len(hand))
    w=row['w']
    p=np.array([[v['x']*w,v['y']*row['h'],v.get('z',0)*w] for v in hand[0]])
    p-=p[0].copy()
    if side=='left':p[:,0]*=-1
    p/=max(norm(p[9]),1e-8)
    root=1 if thumb else 5+4*((j-21)//6)
    joint=1+(j-17)//2 if thumb else ((j-21)//2)%3
    idx=root+joint
    chain=np.vstack([p[0],p[root:root+4]])
    unit=lambda x:x/max(norm(x),1e-8)
    def geom(a,b):
        u,v=unit(a),unit(b)
        return np.r_[np.dot(u,v),np.cross(u,v),
                     np.arctan2(norm(np.cross(a,b)),a@b)/np.pi,
                     norm(a[:2]),norm(b[:2]),norm(a),norm(b)]
    vectors=np.diff(chain,axis=0)
    z=np.r_[np.eye(5)[(root-1)//4],np.eye(3)[joint],
            np.sin(np.radians(base)),np.cos(np.radians(base)),base/180.,
            geom(vectors[joint],vectors[joint+1]),vectors.ravel(),
            np.concatenate([geom(x,y) for x,y in zip(vectors,vectors[1:])]),
            unit(np.cross(p[5],p[17])),p[5],p[9],p[17]]
    return z

def hand_rows(split):
    rows=[]
    for who in plan[split]:
        rows+=read(root/f'u{who}-paired.json')
    for g in glove.groups['val' if split=='validation' else split]:
        rows+=read(T/'finger10'/g/'paired.json')
    return rows

def dataset(split):
    x=[];y=[];a=[];names=[]
    for r in hand_rows(split):
        for k,base in r['angles'].items():
            if base is None or r['expected'].get(k) is None:continue
            x.append(feature(r,int(k),base))
            y.append([r['expected'][k]])
            a.append([base])
            names.append(r['name']+'-'+k)
    assert len(set(names))==len(x)
    return np.array(x),np.array(y),np.array(a),names

def train():
    x,y,_,n=dataset('train')
    a,b,_,m=dataset('validation')
    assert set(n).isdisjoint(m)
    print('eligible',len(n),len(m),flush=True)
    fit('hand',x,y,a,b,train_groups=list(plan['train'])+glove.groups['train'])

def test(group):
    _,model=load_model('hand')
    x,y,base,n=dataset(group)
    pred=predict(x,model)
    return report('hand',group,n,['same'],y,base,pred,model['radius'])

if __name__=='__main__':
    for group in sys.argv[1:]:
        if group=='train':train()
        else:test(group)
