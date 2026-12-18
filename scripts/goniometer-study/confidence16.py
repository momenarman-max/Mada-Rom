"""Learn an arm quality score on archived photos. Crop and mirror siblings always stay together."""
import numpy as np
from arm16 import OUT, require, angles, errors, wrap
from context_train import train, infer, load_model


def geometry(f):
    pts=f["pts"]
    v=f["candidates"]
    ok=np.isfinite(v[:,:,0])
    segments=np.linalg.norm(np.diff(pts[...,:2],axis=2),axis=3)
    a,b=segments.transpose(2,0,1)
    n,k=ok.shape
    alt=np.arange(k)>=k-2
    confidence=pts[:,:,:,2]
    quality=confidence.min(2)
    obs=[quality,confidence.mean(2),confidence[:,:,2],confidence[:,:,1],
         np.broadcast_to(alt,(n,k)),np.broadcast_to(np.arange(k)%2,(n,k)),
         np.log1p(a),np.log1p(b),a/(b+1),b/(a+1),abs(v[:,:,1])/180,
         np.broadcast_to(ok.mean(1)[:,None],(n,k))]
    other=f["opposite"]
    close=np.linalg.norm(pts[:,:,:,0:2]-other[:,:,:,0:2],axis=3)/(a+b+1)[:,:,None]
    obs.extend([np.nan_to_num(close[:,:,j],nan=-1) for j in range(3)])
    # Vote dispersion and the quality of the other architecture's support.
    pair=errors(v[:,:,None],v[:,None]).max(3)
    for family in (np.ones(k,bool),~alt,alt):
        eligible=family[None,None,:]&(~np.eye(k,dtype=bool))[None]&np.isfinite(pair)
        count=np.maximum(1,eligible.sum(2))
        obs.extend([np.where(eligible,pair,180).min(2),
                    np.where(eligible,pair,0).sum(2)/count,
                    ((pair<9)&eligible).sum(2)/count,((pair<30)&eligible).sum(2)/count])
    return np.nan_to_num(np.stack(obs,axis=-1),nan=0).astype(np.float32),ok


def fit():
    with np.load(OUT/"prior-arms.npz",allow_pickle=False) as f:
        x,ok=geometry(f)
        labels=(errors(f["candidates"],f["truth"][:,None]).max(2)<9).astype(np.float32)
        groups=f["groups"]
    unique,index=np.unique(groups,return_inverse=True)
    split=(np.random.default_rng(1603).permutation(len(unique))%5)[index]
    predictions=np.full(ok.shape,np.nan)
    for j in range(5):
        test=split==j
        use=ok&(~test[:,None])
        require(not set(groups[test]).intersection(groups[~test]),"arm leakage")
        # Duplicate balanced examples within a training fold only. Each epoch
        # has more updates than the small 199-photo dataset alone affords.
        rng=np.random.default_rng(1610+j)
        tx,y=x[use],labels[use]
        ix=np.concatenate([rng.choice(np.flatnonzero(y==label),4096) for label in (0,1)])
        model=train(tx[ix],y[ix],1610+j)
        np.savez(OUT/f"quality{j}.npz",mean=model[0],scale=model[1],
                 **{f"p{i}":p for i,p in enumerate(model[2])})
        predictions[test]=infer(x[test],model)
        print(j,int(use.sum()),int(test.sum()),flush=True)
    predictions[~ok]=np.nan
    np.savez(OUT/"arm-training.npz",scores=predictions,valid=ok,split=split,groups=groups)


def scores(f,phase):
    if phase=="prior":
        with np.load(OUT/"arm-training.npz",allow_pickle=False) as trained:
            require(np.array_equal(trained["groups"],f["groups"]),"image grouping changed")
            return trained["scores"]
    x,ok=geometry(f)
    prob=np.mean([infer(x,load_model(OUT/f"quality{j}.npz")) for j in range(5)],axis=0)
    return np.where(ok,prob,np.nan)


def decision(f,quality):
    pts=f["pts"]
    p=f["candidates"]
    k=np.arange(len(p))
    base=f["old"]
    source=f["chosen"]
    b=pts[k,source,:,:2]
    q=pts[:,-2:,:,:2].mean(1)
    suggestion=angles(q)
    agreement=errors(p[:,-2],p[:,-1]).max(1)
    gap=errors(suggestion,base)
    trust=quality[:,-2:].mean(1)-quality[k,source]
    severity=gap.max(1)>25
    # Require evidence from the first architecture as well, or agreement
    # on a bilateral interchange. Do not modify readings with just one vote.
    matched=np.any(errors(p[:,:-2],suggestion[:,None]).max(2)<9,axis=1)
    opposite=f["opposite"][:,0,:,:2]
    alt_opposite=f["opposite"][:,-2:,:,:2].mean(1)
    def cost(a,b):
        return np.linalg.norm(a-b,axis=2).mean(1)
    scale=np.linalg.norm(np.diff(b,axis=1),axis=2).sum(1)
    same=cost(q,b)+cost(alt_opposite,opposite)
    cross=cost(q,opposite)+cost(alt_opposite,b)
    swap=(cross < .3*scale)&(cross < .25*same)&(gap.min(1)>60)
    aligned=(agreement<9)&(gap.min(1)>9)&severity
    supported=matched|swap
    choose=np.nan_to_num(quality,nan=-1).argmax(1)
    winner=p[k,choose]
    # A large forearm reversal: independently mirrored estimates must agree
    # on the wrist-to-elbow direction and show a substantial change in bend.
    weak=f["forearm"]
    axes=angles(weak)
    pair=errors(axes[:,0],axes[:,1])
    mean=angles(weak[:,:,:,:2].mean(1))
    move=errors(mean,base)
    flip=(pair[:,0]<9)&(pair[:,1]<18)&(move[:,0]>45)&(move[:,1]>25)
    safe=aligned&supported&((trust>0)|swap)
    conservative=np.where(flip[:,None],mean,np.where(safe[:,None],suggestion,base))
    strong=(quality[k,choose]-quality[k,source]>.75)&(errors(winner,base).min(1)>9)
    expand=aligned&((trust>.5)|supported)&((trust>0)|swap)
    improved=np.where(flip[:,None],mean,np.where(expand[:,None],suggestion,
                      np.where(strong[:,None],winner,base)))
    return {
        "rank":np.where(np.isfinite(base),winner,base),
        "alternate":np.where(aligned[:,None],suggestion,base),
        "supported":np.where((aligned&supported)[:,None],suggestion,base),
        "ranked":np.where((aligned&supported&((trust>0)|swap))[:,None],suggestion,base),
        "gross_flip":np.where(flip[:,None],mean,base),
        "conservative":conservative,
        "expanded":improved,
    },np.column_stack([agreement,matched,swap,trust])


if __name__=="__main__":
    fit()
