"""Score both mask gates, keep missing readings and compare within each frame.
The exploratory image score does not alter a single site measurement.
"""
import csv
import numpy as np
from guard15 import hypotheses
from split15 import OUT, PREV, ROOT, collect, folds, require
from body_skin14 import DATASETS
from body15 import wrap, rescue
from wrist import checksum


def compare(group, old, target, new, gap):
    require(old.shape==new.shape==(len(target),3),"wrong number of attempts")
    require(np.array_equal(np.isfinite(old),np.isfinite(new)), "changed coverage")
    a,b=(abs(arr-target[:,None]) for arr in (old,new))
    paired=np.isfinite(a)
    if gap!=9:
        require(np.all(b[paired]<=a[paired]), "reject regression")
    return dict(group=group,gate=gap,photos=len(target),usable=int(paired.any(1).sum()),
                pairs=int(paired.sum()),improved=int((b<a).sum()),worse=int((b>a).sum()),
                changed_no_reference=int(((abs(new-old)>0)&~paired).sum()),
                old_mean=float(np.nanmean(a)),new_mean=float(np.nanmean(b)),
                old_max=float(np.nanmax(a)),new_max=float(np.nanmax(b)),
                old_ge9=int((a>=9).sum()),new_ge9=int((b>=9).sum()),
                images_ge9=int((b>=9).any(1).sum()))


def verify_pose():
    names=set()
    for tag,n in [("",220),("extra",75)]:
        with np.load(ROOT/f".tools/body15{tag}/evaluation.npz",allow_pickle=False) as f:
            y,base,chosen=f["truth"],f["base"],f["joint"]
            require(len(base)==n,"wrong number of arms")
            replay,indices=rescue(f["prediction"])
            require(np.array_equal(replay,chosen,equal_nan=True) and np.array_equal(indices,f["selected"]),"different arm")
            require(np.array_equal(np.isfinite(base),np.isfinite(chosen)), "dropped an arm")
            def errors(z):
                return np.column_stack([abs(wrap(z[:,0]-y[:,0])),abs(abs(z[:,1])-abs(y[:,1]))])
            a,b=errors(base),errors(chosen)
            valid=np.isfinite(a)
            require(np.all(b[valid]<=a[valid]),"candidate increased an error")
        import json
        source=json.loads((ROOT/f".tools/pose15{tag}/manifest.json").read_bytes())
        for r in source:
            require(r["sha256"] not in names,"reused photograph")
            names.add(r["sha256"])
    require(len(names)==199,"missing body photos")


def run():
    rows=[]
    for k in DATASETS:
        with np.load(PREV/f"{k}-scores.npz",allow_pickle=False) as f:
            rows.append(compare(k,f["new"],f["truth"],f["new"],"unchanged"))
    dev=collect()
    with np.load(OUT/"shadow.npz",allow_pickle=False) as f:
        require(np.array_equal(f["people"],dev["people"]) and np.array_equal(f["folds"],folds(dev["people"])),"person mismatch")
        dev.update(scores=f["scores"],angles=f["angles"])
    by_subject=dict(zip(dev["people"],folds(dev["people"])))
    with np.load(OUT/"transfer.npz",allow_pickle=False) as f:
        more={name:f[name] for name in f.files}
    require(all(by_subject[p]==j for p,j in zip(more["people"],more["folds"])),"holdout changed")
    require(np.array_equal(more["previous"],np.load(OUT/"additional6-predictions.npz",allow_pickle=False)["updated"],
                           equal_nan=True),"changed prior estimates")
    for title,p in [("PALM_previous",dev),("PALM_other_frame",more)]:
        old=p["previous"]
        for gap,q,active,segments in hypotheses(p["scores"],p["valid"],p["angles"],old):
            rows.append(compare(title,old,p["truth"],q,gap))
            if gap==12:
                np.savez(OUT/f"{title}-comparison.npz",old=old,new=q,active=active,segments=segments,truth=p["truth"])
                if title=="PALM_previous":
                    i=np.flatnonzero((p["people"]=="PALM_0243")&(p["view"]==6))
                    require(len(i)==1,"missing prior maximum")
                    print("PALM_0243 original and candidate",abs(old[i]-p["truth"][i]),abs(q[i]-p["truth"][i]))
    require(sum(r["pairs"] for r in rows if r["gate"]!=9)==4188,"lost pairs")
    verify_pose()
    lock=(ROOT/".tools/angle9/release.lock").read_text(encoding="utf-8-sig").splitlines()
    require(lock==[checksum(ROOT/"lib"/(n+".ts")).upper() for n in ("geometry","landmarkers","tracking")],"measurement engine changed")
    with (ROOT/"docs/Boundary-15.csv").open("w",encoding="utf-8-sig",newline="") as dest:
        w=csv.DictWriter(dest,fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    print("Compared 4188 boundary samples and both projection metrics. Target NOT met.")


if __name__=="__main__":
    run()
