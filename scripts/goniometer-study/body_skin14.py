"""Forearm/background study. Reads archived RGB features only, no camera.
Train a context and an illumination-augmented appearance model out of fold.
The HGR reference is a skin mask, not an isolated forearm annotation.
"""
import numpy as np
import cv2

from context_skin import WORK,DEST as PREV,DATASETS
from context_train import train,infer
from hand_edges import direction
from wrist import ROOT,require

OUT=ROOT/".tools/study14"
ORIGINAL=("palm","reserve","holdout","blind3","blind6")
SOURCE=ROOT/".tools/mask13"


def geometric_angles(prob,valid,cutoffs=(.25,.4,.5,.6,.75),bridge=0):
    # Identical orientation metric, reference and sampling grid as studies 12/13.
    angles=[]
    distance=np.linspace(.6,1.4,17)
    u=np.linspace(-1.45,1.45,291)
    for field,support in zip(prob,valid):
        band=None,None,support,distance,u
        if bridge:
            field=cv2.morphologyEx(field,cv2.MORPH_CLOSE,np.ones((1,bridge),np.uint8))
        angles.append([direction(field>c,band) for c in cutoffs])
    return np.array(angles)


def read_hgr(key):
    with np.load(WORK/f"{key}_bands.npz",allow_pickle=False) as info:
        valid,mask,names=info["valid"],info["mask"],info["names"]
    features=np.load(PREV/f"{key}-inputs.npy",mmap_mode="r",allow_pickle=False)
    groups=np.array([int(n.split("_")[-2][2:]) for n in names])
    return features,valid,mask,groups


def contextual(x):
    """Local color, relative wrist brightness, texture and nearby shade."""
    # Calculated per photo without using its reference.
    bgr=x[:,:,:3]
    wrist=x[0,0,:3]-x[0,0,9:12]
    weighted=(bgr+4)/(wrist+4)
    ans=[x[:,:,i] for i in [0,1,2,3,4,5,6,7,8,13,14,15,16,19,21,22,24]]
    ans.extend([weighted[:,:,j] for j in range(3)])
    ans.extend([weighted.max(2)-weighted.min(2),bgr.mean(2)-wrist.mean()])
    for size in (17,65):
        base=cv2.blur(bgr,(size,5))
        ans.extend([np.linalg.norm(bgr-base,axis=2),base.mean(2),
                    (base[:,:,2]-base[:,:,1])/(base[:,:,2]+5),
                    np.linalg.norm(base-wrist,axis=2)])
    return np.stack(ans,axis=-1)


def palette(data,sample=False,rng=None):
    """A second, nonspatial classifier augmented in feature space for dim light."""
    bgr=data[...,:3]
    wrist=bgr-data[...,9:12]
    if sample:
        # Simulate a range of exposures and white balance for training only.
        gain=rng.uniform(.40,1.4,(len(bgr),1)).astype(np.float32)
        balance=rng.uniform(.87,1.15,bgr.shape).astype(np.float32)
        bgr=np.clip(bgr*gain*balance,0,255)
        wrist=np.clip(wrist*gain*balance,0,255)
    b,g,r=np.moveaxis(bgr,-1,0)
    mean=bgr.mean(-1,keepdims=True)
    colors=(bgr+5)/(mean+5)
    normalized=(wrist+5)/(wrist.mean(-1,keepdims=True)+5)
    features=[bgr,colors,normalized,bgr/(wrist+8),colors-normalized]
    extra=np.stack([(r-b)/(r+5),(r-g)/(g+5),(g-b)/(g+5),r-g,r-b,g-b,
                    (r-g)/(r-b+np.sign(r-b)*4+.01),np.linalg.norm(colors-normalized,axis=-1)],axis=-1)
    return np.concatenate([*features,extra],axis=-1)


def train_hgr():
    OUT.mkdir(parents=True,exist_ok=True)
    rng=np.random.default_rng(1401)
    datasets={k:read_hgr(k) for k in DATASETS}
    training=[]; targets=[]; persons=[]
    for key,(x,valid,mask,groups) in datasets.items():
        for i,g in enumerate(groups):
            choices=np.flatnonzero(valid[i])
            if len(choices)==0: continue
            take=rng.choice(choices,min(len(choices),112),replace=False)
            training.append((x[i].reshape(-1,25)[take],contextual(x[i]).reshape(-1,30)[take]))
            targets.append(mask[i].ravel()[take])
            persons.extend([g]*len(take))
    raw,scene=[np.vstack(f) for f in zip(*training)]
    labels=np.concatenate(targets).astype(np.float32)
    group=np.array(persons)
    for mode in ["context","shade"]:
        probabilities={k:np.full(v[1].shape,np.nan,dtype=np.float32) for k,v in datasets.items()}
        for fold in range(4):
            include=group%4!=fold
            tx=scene[include] if mode=="context" else palette(raw[include],True,rng)
            model=train(tx,labels[include],1400+fold)
            np.savez(OUT/f"{mode}{fold}.npz",mean=model[0],scale=model[1],
                     **{f"p{i}":w for i,w in enumerate(model[2])})
            for key,(x,valid,_,groups) in datasets.items():
                ids=np.flatnonzero(groups%4==fold)
                require(not np.isin(groups[ids],group[include]).any(),"subject overlap")
                for i in ids:
                    features=contextual(x[i]) if mode=="context" else palette(x[i])
                    probabilities[key][i]=infer(features,model)
            print(mode,fold,tx.shape,flush=True)
        for key,p in probabilities.items():
            require(np.isfinite(p).all(),"incomplete predictions")
            np.save(OUT/f"{key}-{mode}.npy",p,allow_pickle=False)
            a=geometric_angles(p,datasets[key][1])
            np.save(OUT/f"{key}-{mode}-angles.npy",a,allow_pickle=False)


if __name__=="__main__":
    cv2.setNumThreads(1)
    train_hgr()
