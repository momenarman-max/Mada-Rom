"""Research-only PALM segmentation. Train a shadow/edge MLP with subject-blocked folds.
The label is the supplied visible skin area, not the angle of a joint.
"""
import cv2
import numpy as np
from split15 import ROOT, OUT as OLD, require, collect, folds, geometric_angles, train, infer

OUT=ROOT/".tools/study16"
CUTS=(.4,.55,.65,.75,.8,.85,.9,.925,.95,.975,.99,.995)


def inputs():
    d=collect()
    with np.load(OLD/"additional/additional6.npz",allow_pickle=False) as f:
        for name in ("bgr","valid","points","mask"):
            d[name]=np.concatenate((d[name],f[name]))
        d["people"]=np.concatenate((d["people"],f["subjects"]))
    with np.load(OLD/"transfer.npz",allow_pickle=False) as f:
        d["truth"]=np.concatenate((d["truth"],f["truth"]))
        d["view"]=np.r_[d["view"],np.full(len(f["truth"]),6)]
        require(np.array_equal(f["people"],d["people"][384:]),"reordered added frames")
    pairs=[]
    for tag in ("previous","other_frame"):
        with np.load(OLD/f"PALM_{tag}-comparison.npz",allow_pickle=False) as f:
            pairs.append(f["new"])
    d["prior"]=np.concatenate(pairs)
    require(len(d["people"])==500 and len(set(d["people"]))==257,"roster changed")
    return d


def context(x,valid,points):
    # Reconstruct an approximate strip geometry from RGB only. Measure
    # directional changes, local texture and fractional shade along the chord.
    x=x.astype(np.float32)
    b,g,r=x.transpose(2,0,1)
    lum=(r+g+b)/3
    tone=(r-b>18)&(r-g>6)&(r>44)&valid
    closed=cv2.morphologyEx(tone.astype(np.uint8),cv2.MORPH_CLOSE,np.ones((1,9),np.uint8))
    left=np.argmax(closed,axis=1)[:,None]
    right=290-np.argmax(closed[:,::-1],axis=1)[:,None]
    length=np.maximum(right-left,1)
    pos=(np.arange(291)-left)/length
    reference=x[tone] if np.any(tone) else x.reshape(-1,3)
    l,m,h=np.percentile(reference,[10,50,90],axis=0)
    features=[b,g,r,(r-g)/(g+8),(r-b)/(b+8),r-g,r-b,b/(lum+5),
              tone,pos,np.abs(pos-.5),length+lum*0,(x[:,:,2]-m[2])/(h[2]-l[2]+2)]
    features.extend(((x+8)/(m+8)).transpose(2,0,1))
    u=np.broadcast_to(np.linspace(-1.45,1.45,291),lum.shape)
    v=np.broadcast_to(np.linspace(.6,1.4,17)[:,None],lum.shape)
    c=points.mean(0)
    span=np.linalg.norm(points[1]-points[0])
    features.extend([u,v,c[0]+u*span,c[1]+v*span,lum*0+span])
    # Relative edge illumination on either side, with no wrap across endpoints.
    for w in (9,31):
        local=cv2.blur(lum,(w,3))
        sigma=np.sqrt(np.maximum(0,cv2.blur(lum*lum,(w,3))-local**2))
        features.extend([local,local-lum,sigma,local/(m.mean()+2)])
        for shift in (-w,w):
            other=local[:,np.clip(np.arange(291)+shift,0,290)]
            features.extend([other,local-other,local/(other+8)])
    for pct in (0.05,.25,.5,.75,.95):
        center=(left+pct*length).astype(int)
        sample=cv2.blur(lum,(11,5))[np.arange(len(x)),center[:,0]][:,None]
        features.extend([lum-sample,lum/(sample+4)])
    return np.stack(features,axis=2).astype(np.float32)


def run():
    cv2.setNumThreads(1)
    OUT.mkdir(exist_ok=True)
    d=inputs()
    rng=np.random.default_rng(1601)
    who=d["people"]
    split=folds(who)
    # Train only on the sixth studio view. Other cameras retain V15.
    idx=np.flatnonzero(d["view"]==6)
    x=np.stack([context(d["bgr"][i],d["valid"][i],d["points"][i]) for i in idx])
    p=np.zeros(d["valid"][idx].shape,dtype=np.float32)
    for j in range(5):
        test=split[idx]==j
        included=idx[~test]
        require(not set(who[idx[test]]).intersection(who[included]),"person overlap")
        use=(rng.random(p.shape)<.15)&d["valid"][idx]&(~test[:,None,None])
        model=train(x[use],d["mask"][idx][use].astype(np.float32),1601+j)
        np.savez(OUT/f"light{j}.npz",mean=model[0],scale=model[1],**{f"p{t}":w for t,w in enumerate(model[2])})
        p[test]=infer(x[test],model)
        print(j, int(use.sum()), len(set(who[idx[test]])),flush=True)
    a=geometric_angles(p,d["valid"][idx],CUTS)
    np.savez(OUT/"light.npz",angles=a,idx=idx,people=who[idx],folds=split[idx],scores=p)


if __name__=="__main__":
    run()
