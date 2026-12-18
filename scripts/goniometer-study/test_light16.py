"""Replay V15 and score the dual-shadow hypothesis. Never used for live ROM."""
import csv
import cv2
import numpy as np
from light16 import OUT, OLD, CUTS, inputs, context, folds, geometric_angles, infer, require, ROOT
from split15 import CUTS as OLD_CUTS, features
from context_train import load_model
from guard15 import hypotheses
from test14 import fresh
from wrist import checksum

ADDED=OUT/"additional"
SOURCE_SHA="b0a2d6a13f454ecb31782e484a5b36f1aea9ce58e9e676c2003e30ab41e0561a"
HIGH=(.85,.9,.925,.95,.975)


def dual(prior, new, old):
    """Require the same abrupt discontinuity and consistent core direction.
    Thresholds investigated on development images only. These are mask proxies.
    """
    baseline=np.column_stack([new[:,0],old[:,0]])
    pair=np.column_stack([new[:,6],old[:,3]])
    core=np.column_stack([new[:,7],old[:,4]])
    target=core.mean(1,keepdims=True)
    shift=target-prior
    sense=np.sign(shift)
    def step(values):
        delta=np.diff(values,axis=1)
        return (np.where(np.isfinite(delta),delta,0)[:,None,:]*sense[:,:,None]>=8).any(2)
    change=(step(new[:,:7])&step(old)&(abs(shift)>9)
            &(np.max(abs(baseline[:,None,:]-prior[:,:,None]),2)<3)
            &(np.ptp(pair,axis=1,keepdims=True)<3)
            &(np.ptp(core,axis=1,keepdims=True)<3))
    return np.where(change,prior+.85*shift,prior)


def training():
    data=inputs()
    with np.load(OUT/"light.npz",allow_pickle=False) as d:
        idx=d["idx"]
        require(np.array_equal(d["people"],data["people"][idx]),"different dev roster")
        values=d["angles"]
    scores=np.concatenate([np.load(OLD/p,allow_pickle=False)["scores"] for p in ("shadow.npz","transfer.npz")])
    v=geometric_angles(scores[idx],data["valid"][idx],HIGH)
    prior=data["prior"]
    updated=prior.copy()
    updated[idx]=dual(prior[idx],values,v)
    return data["people"],data["truth"],prior,updated


def external(folder=ADDED, group="additional6", n=97, digest=SOURCE_SHA,
             roster="8eb1e80fe6c945936be048f069e4a9d6f37cb9f81a26267466ad9523a5f03d41"):
    require(checksum(folder/"roster.json")==roster,"new roster changed")
    history=inputs()
    people,truth,_,base=fresh(group,(1,n,digest),folder=folder,output_folder=OUT)
    require(not set(people).intersection(history["people"][:130]),"prior studio training leak")
    fold=folds(history["people"])
    by_id=dict(zip(history["people"],fold))
    selection=np.array([by_id[p] for p in people])
    with np.load(folder/(group+".npz"),allow_pickle=False) as f:
        x,valid,pts=[f[tag] for tag in ("bgr","valid","points")]
    def predict(mapper,dest,name):
        matrix=np.stack([mapper(a,v,p) for a,v,p in zip(x,valid,pts)])
        out=np.zeros(valid.shape,np.float32)
        for n in range(5):
            test=selection==n
            require(not set(people[test]).intersection(history["people"][fold!=n]),"subject leak")
            out[test]=infer(matrix[test],load_model(dest/f"{name}{n}.npz"))
        return out
    a=predict(lambda b,v,p:features(b,v,p,6),OLD,"shadow")
    b=predict(context,OUT,"light")
    prior=list(hypotheses(a,valid,geometric_angles(a,valid,OLD_CUTS),base))[-1][1]
    updated=dual(prior,geometric_angles(b,valid,CUTS),geometric_angles(a,valid,HIGH))
    return people,truth,prior,updated


def summarize(label,source):
    people,y,old,new=source
    a,b=[abs(t-y[:,None]) for t in (old,new)]
    mask=np.isfinite(a)
    require(np.array_equal(np.isfinite(old),np.isfinite(new)),"modified coverage")
    np.savez(OUT/f"palm-{label}.npz",people=people,truth=y,old=old,new=new)
    return dict(group=label,photos=len(y),subjects=len(set(people)),compared_images=int(mask.any(1).sum()),
                paired=int(mask.sum()),improved=int((b<a).sum()),worsened=int((b>a).sum()),
                changed_unpaired=int(((abs(new-old)>0)&~mask).sum()),prior_max=float(np.nanmax(a)),
                new_max=float(np.nanmax(b)),prior_mean=float(np.nanmean(a)),new_mean=float(np.nanmean(b)),
                prior_ge9=int((a>=9).sum()),new_ge9=int((b>=9).sum()))


if __name__=="__main__":
    cv2.setNumThreads(1)
    rows=[summarize("prior",training()),summarize("additional",external())]
    for row in rows:
        print(*row.values())
    with (ROOT/"docs/Boundary-16.csv").open("w",encoding="utf-8-sig",newline="") as dest:
        w=csv.DictWriter(dest,fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    require(not any(r["worsened"] for r in rows),"Reject this branch. Regression detected.")
