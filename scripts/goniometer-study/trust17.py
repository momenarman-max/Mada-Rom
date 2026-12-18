"""Estimate per-axis reliability on prior photos only. No reference is passed at inference."""
import numpy as np
from batch17 import OUT, OLD, join, angles, errors, require
from context_train import train, infer, load_model
from arm16 import wrap

def proposals(d):
    p=d["pts"]
    large=d["large"].copy()
    lengths=np.linalg.norm(np.diff(large[...,:2],axis=2),axis=-1)
    outside=((large[...,:2]<=0)|(large[...,:2]>=d["sizes"][:,None,None,:])).any((2,3))
    short=lengths.min(-1)<np.maximum(6,.018*d["sizes"].min(1))[:,None]
    large[outside|short|(large[...,2].min(2)<.35)]=np.nan
    return np.concatenate([p[:,:8],p[:,8:].mean(1,keepdims=True),large.mean(1,keepdims=True)],axis=1),large


def features(d):
    arms,large=proposals(d)
    val=angles(arms)
    valid=np.isfinite(val[...,0])
    n,k=valid.shape
    L=np.linalg.norm(np.diff(arms[...,:2],axis=2),axis=-1)
    a,b=L.transpose(2,0,1)
    c=arms[...,2]
    gap=errors(val[:,:,None],val[:,None])
    def repeat(z):
        return np.broadcast_to(z,(n,k))
    lead=[np.log1p(a),np.log1p(b),np.log((a+1)/(b+1)),c.min(-1),c.mean(-1),
          *np.moveaxis(c,-1,0),abs(val[...,1])/180,repeat(valid[:,:8].mean(1)[:,None])]
    for ix in (0,1,8,9):
        lead.append(repeat(np.arange(k)%2==ix) if ix<2 else repeat(np.arange(k)==ix))
    # Distance from a candidate to the pose projected by each paired network.
    for ref in (8,9):
        delta=np.linalg.norm(arms[...,:2]-arms[:,ref:ref+1,:,:2],axis=-1)
        lead.extend(np.moveaxis(delta/(1+np.minimum(a,b))[...,None],-1,0))
    paired=np.concatenate([arms[:,[2,3,0,1,5,4,7,6]],d["pts"][:,8:9],large[:,:1]],axis=1)
    second=np.concatenate([arms[:,:8],d["pts"][:,9:],large[:,1:]],axis=1)
    pair=errors(angles(paired),angles(second))
    common=np.stack(lead,axis=-1)
    both=[]
    for col in range(2):
        axes=[repeat(col),pair[...,col],pair[...,1-col]]
        for mask in (np.arange(k)<8,np.arange(k)>=8):
            diff=gap[...,col]
            good=np.isfinite(diff)&mask[None,None]&(~np.eye(k,dtype=bool))[None]
            count=good.sum(2).clip(1)
            axes.extend([np.where(good,diff,180).min(2),
                         np.where(good,diff,0).sum(2)/count,
                         ((diff<9)&good).sum(2)/count,((diff<18)&good).sum(2)/count])
        both.append(np.concatenate([common,np.stack(axes,axis=-1)],axis=-1))
    return np.nan_to_num(np.stack(both,axis=2),nan=-1).astype(np.float32),val,valid,pair


def fit():
    d=join(OLD)
    x,v,ok,_=features(d)
    y=(errors(v,d["truth"][:,None])<9).astype(np.float32)
    groups=d["groups"]
    photos,idx=np.unique(groups,return_inverse=True)
    fold=(np.random.default_rng(1729).permutation(len(photos))%5)[idx]
    quality=np.full(y.shape,np.nan)
    require(len(photos)==433,"training set changed")
    for j in range(5):
        test=fold==j
        require(not set(groups[test]).intersection(groups[~test]),"overlapping photos")
        use=ok&~test[:,None]
        xx=x[use].reshape(-1,x.shape[-1])
        yy=y[use].reshape(-1)
        rng=np.random.default_rng(1740+j)
        ix=np.concatenate([rng.choice(np.flatnonzero(yy==k),4096) for k in [0,1]])
        model=train(xx[ix],yy[ix],1740+j)
        np.savez(OUT/f"trust{j}.npz",mean=model[0],scale=model[1],
                 **{f"p{k}":p for k,p in enumerate(model[2])})
        quality[test]=infer(x[test],model)
        print("fold",j,"train votes",len(yy),"held arms",test.sum(),flush=True)
    np.savez(OUT/"grouped.npz",groups=groups,fold=fold,quality=quality)


def predict(d,grouped=False):
    x,v,ok,pair=features(d)
    if grouped:
        with np.load(OUT/"grouped.npz",allow_pickle=False) as f:
            require(np.array_equal(d["groups"],f["groups"]),"group order")
            quality=f["quality"]
    else:
        quality=np.mean([infer(x,load_model(OUT/f"trust{j}.npz")) for j in range(5)],axis=0)
    quality=np.where(ok[...,None],quality,np.nan)
    b=d["baseline"]
    i=np.arange(len(v))
    primary=v[i,d["chosen"]]
    qa=quality[i,d["chosen"]]
    # Only estimate improvement relative to the source the model actually scored.
    intact=(errors(primary,b)<1e-8).all(1)
    m,h=v[:,8],v[:,9]
    gap=errors(h,b)
    change=errors(m,b)
    stable=pair[:,9]
    consistent=errors(m,h)
    delta=quality[:,9]-qa
    aligned=(consistent<change)&(consistent<gap)&(pair[:,8]<9)&(stable<4.5)
    shared=aligned&intact[:,None]&(change>9)&(gap>18)&(consistent<18)
    # Also test agreement of the two resolutions when the original landmark
    # is furthest from the bulk of the hypotheses. Keep missing views missing.
    centered=wrap(v-b[:,None])
    centered[...,1]=abs(v[...,1])-abs(b[:,None,1])
    direct=wrap(h-b)
    direct[:,1]=abs(h[:,1])-abs(b[:,1])
    support=((np.sign(direct[:,None])*centered)>9).sum(1)
    same=(support>=4)&(consistent<9)&(gap>18)&(change>9)&intact[:,None]
    relaxed=(aligned&intact[:,None]&(change>9)&(gap>13.5)&(consistent<9))
    # The whole-arm mode preserves the geometry of one estimated chain.
    def replace(mask):
        return np.where(mask&np.isfinite(b)&np.isfinite(h),h,b)
    def whole(mask):
        return replace(mask.all(1)[:,None])
    trusted=shared&(delta>0)
    precise=(stable<2.25)&(pair[:,8]<4.5)
    def adjust(amount):
        # Bend is unsigned. Interpolate magnitude, not through zero at a sign change.
        shifted=b+amount
        shifted[:,0]=wrap(shifted[:,0])
        shifted[:,1]=np.copysign(np.clip(abs(b[:,1])+amount[:,1],0,180),b[:,1])
        return shifted
    def mix(active):
        medium=(stable<9)&(pair[:,8]<9)&(consistent<9)&(gap>18)&(change>9)
        partial=(active|medium)&(delta>0)&intact[:,None]
        return np.where((active&precise) | (partial&(quality[:,9]>.5)),h,
                        np.where(partial,adjust(direct*.5),b))
    cautious=mix(trusted)
    # When the two forearm directions straddle the fully folded pose,
    # a laterality flip can escape unsigned-bend comparisons. Require a
    # second localization on both views and a substantial change of heading.
    raw=d["large"]
    unfiltered=angles(raw)
    raw_vote=angles(raw.mean(axis=1))
    confirmed=(np.min(raw[...,2],axis=(1,2))>.5)&(errors(unfiltered[:,0],unfiltered[:,1]).max(1)<22.5)
    folded=(abs(b[:,1])>150)&(np.min(abs(unfiltered[...,1]),axis=1)>90)
    reversed_side=(np.sign(unfiltered[...,1])!=np.sign(b[:,None,1])).all(1)
    folded_fix=(intact&confirmed&folded&reversed_side&
                (errors(raw_vote,b)[:,0]>45)&(errors(raw_vote,b)[:,1]>18))
    # If four or more estimates of a nearly straight arm show substantially
    # more bend, use the median over complete, paired arm measurements.
    strong=(centered[:,:,1]>18).sum(axis=1)>=4
    small=(abs(b[:,1])<27)&(abs(m[:,1])>abs(b[:,1])+18)
    ambiguous=intact&strong&small&(pair[:,8,1]<4.5)&(stable[:,1]>9)
    median=np.ma.median(np.ma.masked_invalid(centered),axis=1).filled(0)
    extended=np.where(folded_fix[:,None],raw_vote,np.where(ambiguous[:,None],adjust(median),cautious))
    candidates={
        "unchanged":b,
        "all_large":replace(np.isfinite(h)),
        "prefer_score":replace((delta>0)&intact[:,None]),
        "supported":replace(shared),
        "axis_trust":replace(shared&(delta>0)),
        "chain":whole(shared),
        "chain_trust":whole(shared&(delta>0)),
        "chain_margin":whole(shared&(delta>.15)),
        "resolutions":replace((shared|same)&(delta>0)),
        "relaxed":replace((shared|relaxed)&(delta>0)),
        "voted":replace(shared|same),
        "stable":replace(shared&(stable<2.25)&(pair[:,8]<4.5)),
        "strict":replace(trusted&precise),
        "cautious":cautious,
        "extended":extended,
        "moderate":mix((shared|relaxed)&(delta>0)),
    }
    return candidates,dict(stable=stable,gap=gap,change=change,consistent=consistent,delta=delta,
                           qa=qa,ql=quality[:,9],qm=quality[:,8],intact=intact,shared=shared,
                           folded=folded_fix,ambiguous=ambiguous)


if __name__=="__main__":
    fit()
