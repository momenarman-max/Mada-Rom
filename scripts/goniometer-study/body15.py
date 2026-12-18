"""Fixed out-of-source check on two-dimensional, manually annotated arms.
Score each anatomical side even when the other arm is also eligible.
"""
import csv
import json
import numpy as np
from wrist import ROOT, require, checksum

FILES=ROOT/".tools/body15"
DATA=ROOT/".tools/pose15"
MANIFEST="e2f7d5621710e02b74e21f5803f2f7562a5738ddd8cfef1cefef512383773b46"
DETECTORS=("predictions","full-mirror","heavy","heavy-mirror")
POINTS=("shoulder","elbow","wrist")


def wrap(v):
    return (v+180)%360-180


def signal(pts):
    u,v=np.diff(np.array(pts),axis=0)
    if min(np.linalg.norm(u),np.linalg.norm(v))==0:
        return np.full(2,np.nan)
    heading=np.degrees(np.arctan2(v[1],v[0]))
    return np.array([heading,wrap(heading-np.degrees(np.arctan2(u[1],u[0])))])


def estimate(row,side,flip):
    if row["status"]!="ok" or len(row["poses"])!=1:
        return np.full(2,np.nan)
    if flip:
        side="left" if side=="right" else "right"
    a=row["poses"][0][side]
    pts=[]
    for p in POINTS:
        x,y=a[p]["x"],a[p]["y"]
        if not (0<x<1 and 0<y<1 and a[p]["presence"]>=.65 and a[p]["visibility"]>=.65):
            return np.full(2,np.nan)
        pts.append([(1-x if flip else x)*row["width"], y*row["height"]])
    limit=max(6,.018*min(row["width"],row["height"]))
    if np.min(np.linalg.norm(np.diff(pts,axis=0),axis=1))<limit:
        return np.full(2,np.nan)
    return signal(pts)


def rescue(prediction):
    """Select a whole predicted arm, never splice points from different detections."""
    base=prediction[:,0]
    alts=prediction[:,1:]
    votes=wrap(alts-alts[:,0:1])
    target=wrap(alts[:,0]+np.median(votes,axis=1))
    best=np.argmin(np.sum(abs(wrap(alts-target[:,None,:])),axis=2),axis=1)
    candidate=alts[np.arange(len(alts)),best]
    # Three alternatives consistent within 18° for both rays and a gross disagreement.
    triple=(np.ptp(votes,axis=1).max(1)<18)&(abs(wrap(candidate-base)).min(1)>30)
    # When Full is inconsistent with Heavy, require close mirror symmetry of Heavy.
    heavy=(abs(wrap(alts[:,1]-alts[:,2])).max(1)<9)&(abs(wrap(alts[:,1]-base)).min(1)>45)
    chosen=np.where(triple,best+1,np.where(heavy,2,0))
    return prediction[np.arange(len(base)),chosen],chosen


def test(files=FILES,data=DATA,digest=MANIFEST,counts=(141,220),title="Projection-15"):
    require(checksum(data/"manifest.json")==digest,"cohort changed")
    images=json.loads((data/"manifest.json").read_bytes())
    outputs={k:json.loads((files/(k+".json")).read_bytes()) for k in DETECTORS}
    require(all(set(o)=={r["file"] for r in images} for o in outputs.values()),"lost photos")
    predictions=[];ref=[];labels=[]
    for i,r in enumerate(images):
        fn=r["file"]
        require(checksum(data/fn)==r["sha256"],"changed photo")
        for k in outputs:
            o=outputs[k][fn]
            require((o["width"],o["height"])==(r["width"],r["height"]),"incorrect rotation")
        for arm in r["arms"]:
            predictions.append([estimate(outputs[k][fn],arm["side"],"mirror" in k) for k in DETECTORS])
            ref.append(signal([arm[p] for p in POINTS]))
            labels.append((i+1,arm["side"]))
    require((len(images),len(predictions))==counts,"wrong sample count")
    truth=np.array(ref)
    prediction=np.array(predictions)
    base=prediction[:,0]
    # Test a consensus correction, using only detector results. No change
    # when any alternate view is missing or the votes disagree by >=3°.
    alts=prediction[:,1:]
    votes=wrap(alts-alts[:,0:1])
    consensus=wrap(alts[:,0]+np.median(votes,axis=1))
    shift=wrap(consensus-base)
    ok=(np.ptp(votes,axis=1)<3)&(abs(shift)>9)
    choices={"base":base, "mean":np.where(np.isfinite(shift),wrap(base+shift/2),base),
             "guard":np.where(ok,wrap(base+shift*.5),base)}
    choices["joint"],selected=rescue(prediction)
    output=[]
    # Compare signed axes using a circle, elbow flexion using unsigned magnitude.
    for j,metric in enumerate(["forearm_projection","elbow_magnitude"]):
        def err(a):
            return abs(wrap(a[:,j]-truth[:,j])) if j==0 else abs(abs(a[:,j])-abs(truth[:,j]))
        a=err(base)
        valid=np.isfinite(a)
        for name,q in choices.items():
            b=err(q)
            require(np.array_equal(valid,np.isfinite(b)), "coverage changed")
            output.append(dict(metric=metric,method=name,attempts=len(a),paired=int(valid.sum()),
                       usable_images=len({n for (n,_),use in zip(labels,valid) if use}),
                       missing=int((~valid).sum()),mean=float(np.nanmean(b)),maximum=float(np.nanmax(b)),
                       ge9=int((b>=9).sum()),improved=int((b<a-1.e-9).sum()),worse=int((b>a+1.e-9).sum())))
            print(*output[-1].values())
    np.savez(files/"evaluation.npz",truth=truth,prediction=prediction,labels=labels,selected=selected,**choices)
    with (ROOT/f"docs/{title}.csv").open("w",encoding="utf-8-sig",newline="") as dest:
        w=csv.DictWriter(dest,fieldnames=list(output[0]))
        w.writeheader()
        w.writerows(output)


if __name__=="__main__":
    test()
    test(ROOT/".tools/body15extra",ROOT/".tools/pose15extra",
         "6ce51840002ac9b2c886b2da35e191c4524b2c03ce14db7f605359de8b9d1cde",
         (58,75),"Short-15")
