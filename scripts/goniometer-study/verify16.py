"""Compare the frozen arm policy and audit mask reproduction separately.
Keep all failed variants. A result with a single increase fails the no-loss check.
"""
import csv
import numpy as np
from arm16 import ROOT, OUT, DB, CURRENT, PRIOR, CHECK, require, checksum, records, pack, errors
from test_arm16 import evaluate
from anchor16 import check
from confidence16 import decision, scores


def stats(phase, metric, method, a, b):
    valid=np.isfinite(a)
    require(np.array_equal(valid,np.isfinite(b)),"paired availability changed")
    row=dict(group=phase,metric=metric,method=method,attempts=a.size,
             pairs=int(valid.sum()),missing=int((~valid).sum()),
             improved=int((b<a).sum()),worse=int((b>a).sum()),
             mean_before=float(np.nanmean(a)),mean_after=float(np.nanmean(b)),
             max_before=float(np.nanmax(a)),max_after=float(np.nanmax(b)),
             ge9_before=int((a>=9).sum()),ge9_after=int((b>=9).sum()))
    return row


def tables(path,rows):
    with (ROOT/f"docs/{path}-16.csv").open("w",encoding="utf-8-sig",newline="") as out:
        w=csv.DictWriter(out,fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def verify_masks():
    results=[]
    combined=[]
    for k in ("hgr1","hgr2a","hgr2b"):
        with np.load(DB/f"hgr16/{k}-bimodal.npz",allow_pickle=False) as d:
            with np.load(DB/f"study14/{k}-scores.npz",allow_pickle=False) as ref:
                require(np.array_equal(d["old"],ref["new"],equal_nan=True),"HGR starting values")
                require(np.array_equal(d["reference"],ref["truth"],equal_nan=True),"HGR reference")
            for field in ("independent","bimodal"):
                require(np.array_equal(np.isfinite(d[field]),np.isfinite(d["old"])),"changed HGR coverage")
            combined.append([abs(d[field]-d["reference"][:,None]) for field in ("old","independent","bimodal")])
    a,narrow,joined=[np.concatenate(x) for x in zip(*combined)]
    results.extend([stats("HGR","skin","moderate",a,narrow),stats("HGR","skin","both_outlines",a,joined)])
    dev=np.load(OUT/"palm-late_dev.npz",allow_pickle=False)
    start=0
    for name in ("prior","additional","last_all"):
        with np.load(OUT/f"palm-{name}.npz",allow_pickle=False) as d:
            y=d["truth"][:,None]
            before=d["old"]
            if name=="last_all":
                after=d["new"]
            else:
                section=slice(start,start+len(y))
                require(np.array_equal(dev["old"][section],d["new"],equal_nan=True),"wrong partial-start estimates")
                require(np.array_equal(dev["truth"][section],d["truth"],equal_nan=True),"wrong partial references")
                require(np.array_equal(dev["people"][section],d["people"]),"wrong partial person")
                after=dev["new"][section]
                start+=len(y)
            require(np.array_equal(np.isfinite(before),np.isfinite(after)),"PALM coverage")
            require(not np.any((abs(before-after)>0)&~np.isfinite(y)),"unscored adjustment")
            results.append(stats("PALM_"+name,"skin","both_rules",abs(before-y),abs(after-y)))
    require(start==597 and sum(r["pairs"] for r in results[1:])==4610,"wrong number of mask comparisons")
    return results


def run():
    manifest=records(PRIOR+CURRENT+CHECK)
    require(len(manifest)==len(set(r["file"] for r in manifest))==len(set(r["sha256"] for r in manifest))==433,
            "photo reuse")
    pack("check")
    rows=verify_masks()
    poses=[]
    for phase,parts in (("prior",PRIOR),("current",CURRENT),("check",CHECK)):
        poses.extend(evaluate(phase))
        anchored=check(phase,parts)
        with np.load(OUT/f"{phase}-arms.npz",allow_pickle=False) as d:
            methods,info=decision(d,scores(d,phase))
            a=errors(d["old"],d["truth"])
            for tag,q in [("conservative",methods["conservative"]),("joint_check",anchored)]:
                b=errors(q,d["truth"])
                for j,metric in enumerate(("forearm","elbow")):
                    row=stats(phase,metric,tag,a[:,j],b[:,j])
                    rows.append(row)
                    if tag=="joint_check":
                        print(phase,metric,row["pairs"],row["improved"],row["worse"],row["ge9_after"],round(row["max_after"],3))
    tables("Projection",poses)
    tables("Audit",rows)
    lock=(DB/"angle9/release.lock").read_text(encoding="utf-8-sig").splitlines()
    require(lock==[checksum(ROOT/"lib"/(n+".ts")).upper() for n in ("geometry","landmarkers","tracking")],"live estimator changed")
    require(all(r["worse"]==0 for r in rows),"reject any method with a paired increase")
    print("No paired increases in audit methods. Maximum-error target NOT met.")


if __name__=="__main__":
    run()
