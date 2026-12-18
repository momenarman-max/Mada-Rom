"""Instrumented glove experiment. No use of pose labels as image features.
The glove-centred crops are supplied by the reference rig, not the deployed site.
"""
import sys
from common import *
from PIL import Image

groups={'train':['train1','train2','train3','train4'],'val':['val1'],'test':['test1'],'confirmation':['test2']}
keys=list(map(str,range(21,45,2)))
folder=T/'finger10'

def feature(im,side):
    # The wrist tracker was used for crop position only. Canonicalise handedness.
    s=im.convert('RGB').resize((64,64),Image.Resampling.BILINEAR)
    a=np.asarray(s,dtype=float)/255
    if side=='left':a=a[:,::-1]
    g=a.mean(axis=2)
    dy,dx=np.gradient(g)
    q=(np.arctan2(dy,dx)%np.pi)*8/np.pi
    b=q.astype(int)
    r=q-b
    m=np.hypot(dy,dx)
    v=np.eye(8)
    hist=((1-r[...,None])*v[b%8]+r[...,None]*v[(b+1)%8])*m[...,None]
    hist=hist.reshape(8,8,8,8,8).sum((1,3))
    hist=hist/(np.linalg.norm(hist,axis=-1,keepdims=True)+.05)
    rgb=a.reshape(8,8,8,8,3).mean((1,3))
    rgb=(rgb-rgb.mean(axis=(0,1)))/(rgb.std(axis=(0,1))+.03)
    return np.r_[hist.ravel(),rgb.ravel()*.3,1 if side=='left' else -1]

def load(group,check=False):
    X=[];Y=[];B=[];names=[];sha=[];bad=0
    for key in groups[group]:
        manifest=folder/key/'references.json'
        refs=read(manifest)
        if check:
            base=read(folder/key/'paired.json')
            assert len(base)==len(refs)
        for j,row in enumerate(refs):
            p=Path(row['file'])
            assert p.resolve().is_relative_to(folder.resolve()) and digest(p)==row['sha256']
            ref=row.get('expected')
            if not ref or any(ref.get(i) is None for i in keys):
                bad+=1
                continue
            with Image.open(p) as im:X.append(feature(im,row['side']))
            Y.append([ref[i] for i in keys])
            sha.append(row['sha256'])
            names.append(row['name'])
            if check:
                assert base[j]['name']==row['name'] and ref==base[j]['expected']
                B.append([base[j]['angles'][i] for i in keys])
    return np.asarray(X),np.asarray(Y),np.array(B,float),names,sha,bad

def dist(a,b):
    return np.maximum(0.,(a*a).sum(1)[:,None]+(b*b).sum(1)-2*a@b.T)
def kernel(d,scale):
    return np.exp(-d/scale)
def train():
    x,y,_,_,sha,bad=load('train')
    a,b,_,_,shav,badv=load('val')
    assert set(sha).isdisjoint(shav)
    D=dist(x,x);V=dist(a,x)
    c=y.mean(axis=0)
    scale0=np.median(D)
    models=[]
    for scale in (scale0*.25,scale0,scale0*3):
        k=kernel(D,scale)
        for alpha in (.01,.1,1.):
            coeff=np.linalg.solve(k+np.eye(len(y))*alpha,y-c)
            pred=kernel(V,scale)@coeff+c
            s=stats(b-pred)
            models.append((s['maximum'],s['mean'],scale,alpha,coeff,s))
    _,_,scale,reg,w,val=min(models,key=lambda z:z[:2])
    print(len(x),bad,len(a),badv,val)
    save_model('glove',dict(train_groups=groups['train'],n_train=len(x),bad_train=bad,
        omitted_val=badv,validation=val,reg=reg,selection='minimum validation maximum then MAE',
        dev_images=sorted(set(sha+shav))),X=x,w=w,intercept=c,scale=scale)
def test(split):
    spec,m=load_model('glove')
    x,y,b,names,sha,bad=load(split,True)
    assert set(spec['dev_images']).isdisjoint(sha)
    pred=kernel(dist(x,m['X']),m['scale'])@m['w']+m['intercept']
    r=compare(y,b,pred)
    print(split,len(y),bad,r,flush=True)
    save(root/f'glove-{split}.json',dict(r,excluded_frames=bad,hash=spec['hash']))
    export('glove-'+split,[dict(name=n,id=k,reference=y[i,j],v9=b[i,j] if np.isfinite(b[i,j]) else '',prediction=pred[i,j]) for i,n in enumerate(names) for j,k in enumerate(keys)])
if __name__=='__main__':
    if sys.argv[1]=='train':train()
    else:test(sys.argv[1])
