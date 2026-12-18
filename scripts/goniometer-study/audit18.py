"""Replay, record failures, compare read-by-read. All reporting is offline only."""
import csv
from pathlib import Path
from collections import Counter
import numpy as np
from arm16 import DB,errors,require,angles,records
from batch17 import TESTS
from spatial18 import source,load,hashfile,OUT,labels,ARCHIVE,NEW,spatial_candidates
from compare18 import dataset,PRIOR,LOCKS
from project18 import candidates
from consensus18 import extra,votes
from profile18 import profile

DOCS=DB.parent/"docs"
ALL=(*PRIOR,*NEW,"test")
SPATIAL=(*ARCHIVE,*NEW,"test")
AXES=("heading","elbow_2d","elbow_3d")
HERE=Path(__file__).resolve().parent


def audit_inputs():
    lineage=(OUT/"locked.txt").read_text(encoding="utf-8-sig").splitlines()
    snapshots=[HERE/name for name in ("project18.py","consensus18.py","spatial18.py")]
    snapshots+=sorted(OUT.glob("spatial-*.npz"))
    require([hashfile(p).upper() for p in snapshots]==lineage[3:],"prior lock drift")
    frozen=(OUT/"profile-lock.txt").read_text(encoding="utf-8-sig").splitlines()
    files=[HERE/"profile18.py",*sorted(OUT.glob("profile-*.npz"))]
    require(frozen[0]=="flexion" and frozen[5:]==[hashfile(p).upper() for p in files],"profile lock drift")
    training={"train":"936aa8517ced7ed4d6eb181dae734e2281d439c3b2b349a3b16d227da8cbd43a",
              "side":"c7d7bc60db2ec2b1c8696ec4bdda279a0db9beaece435a1eb637e6429083e294"}
    prior=[r for parts in TESTS.values() for r in records(parts)]
    new=[r for t,(digest,ref) in LOCKS.items() for r in records(((source(t).name,18,digest),))]
    train=[]
    for tag,digest in training.items():
        n=156 if tag=="train" else 72
        train.extend(records(((source(tag).name,n,digest),)))
    require(len(prior)==701 and len(new)==54 and len(train)==228,"image counts")
    photos=prior+new+train
    require(len({r["sha256"] for r in photos})==len(photos),"duplicate photo")
    require(len({r["file"] for r in photos})==len(photos),"filename collision")
    clip=lambda rows:{(r["video"],r["rep"]) for r in rows if "video" in r}
    require(clip(train).isdisjoint(clip(prior+new)),"repetition reused")
    require(len({r["subject"] for r in new})==8,"new participant count")
    require(len({(r["subject"],r["exercise"]) for r in new})==9,"same subject and exercise")
    side_ids={r["subject"] for r in load(source("side")/"manifest.json")}
    test_ids={r["subject"] for r in load(source("test")/"manifest.json")}
    require(side_ids.isdisjoint(test_ids),"profile subject reuse")
    for tag in NEW+("test",):
        folder=source(tag)
        require(hashfile(folder/"manifest3d.json")==LOCKS[tag][1],"marker trajectory drift")
        rows=load(folder/"manifest.json")
        refs=load(folder/"manifest3d.json")
        require(len(rows)==len(refs)==18,"3D count")
        for r,f in zip(rows,refs):
            require(all(r[k]==f[k] for k in ("file","subject","frame_index","video")),"marker order")
            for a,h in zip(r["arms"],f["arms"]):
                u,v=np.diff(np.array([h[k] for k in ("shoulder","elbow","wrist")]),axis=0)
                measured=np.degrees(np.arctan2(np.linalg.norm(np.cross(u,v)),u@v))
                require(a["side"]==h["side"] and abs(measured-h["elbow_bend_deg"])<1e-6,"marker check")
    lock=(DB/"angle9/release.lock").read_text(encoding="utf-8-sig").splitlines()
    require(lock==[hashfile(DB.parent/"lib"/(k+".ts")).upper() for k in ("geometry","landmarkers","tracking")],
            "live angle function changed")


def write_csv(filename,cols,data):
    with open(DOCS/filename,"w",encoding="utf-8",newline="") as f:
        table=csv.writer(f)
        table.writerow(cols.split())
        for row in data:
            table.writerow(["" if isinstance(k,(float,np.floating)) and not np.isfinite(k) else k for k in row])


def metric(tag,key,axis,old,new):
    present=np.isfinite(old)
    require(np.array_equal(present,np.isfinite(new)),"reading coverage drift")
    a,b=old[present],new[present]
    def stats(x):
        return [np.mean(x),np.median(x),np.percentile(x,95),np.max(x),np.sum(x>=9)] if len(x) else [""]*5
    return [tag,key,axis,len(old),len(a),len(old)-len(a),(b<a).sum(),(b>a).sum(),(b==a).sum(),*stats(a),*stats(b)]


def evaluate(tag,mode):
    d=dataset(tag)
    b=d["previous"]
    t=d["truth"]
    variants=candidates(d)
    variants.update(extra(d,votes(tag,d)))
    # Final exploratory recombination after the additional profile test.
    # The broader transformed heading vote increased one previously good angle.
    # Preserve that failed candidate in the comparison report.
    z=np.column_stack([variants["aug_major"][:,0],variants["dual"][:,1]])
    before=errors(b,t)
    summary=[]
    for k,q in variants.items():
        e=errors(q,t)
        for j in range(2):
            summary.append(metric(tag,k,AXES[j],before[:,j],e[:,j]))
    target=t.copy()
    if tag in SPATIAL:
        ids,ref=labels(tag)
        spatial,_=spatial_candidates(tag,z)
        profiles,_=profile(tag,z)
        options={**spatial,**{"side_"+k:q for k,q in profiles.items()}}
        b=np.column_stack([b,abs(b[:,1])])
        z=np.column_stack([z,profiles[mode]])
        target=np.column_stack([t,ref])
        before=np.column_stack([before,abs(b[:,2]-ref)])
        for k,q in options.items():
            summary.append(metric(tag,k,AXES[2],before[:,2],abs(q-ref)))
    after=errors(z,t)
    if tag in SPATIAL:
        after=np.column_stack([after,abs(z[:,2]-ref)])
    require(np.isfinite(target).all(),"reference failure")
    n=len(z)
    sides=np.array(["left","right"])[d["side"]]
    detail=[]
    for j,axis in enumerate(AXES[:z.shape[1]]):
        a,c=before[:,j],after[:,j]
        summary.append(metric(tag,"selected",axis,a,c))
        if tag in SPATIAL:
            for side in ("left","right"):
                ix=sides==side
                summary.append(metric(tag+"_"+side,"selected",axis,a[ix],c[ix]))
        for i in range(n):
            state=("missing" if not np.isfinite(a[i]) else "worse" if c[i]>a[i] else
                   "improved" if c[i]<a[i] else "unchanged")
            fmt=abs if j==1 else float
            detail.append([tag,int(d["groups"][i]),ids[i] if tag in SPATIAL else "",sides[i],axis,
                           fmt(target[i,j]),fmt(b[i,j]),fmt(z[i,j]),a[i],c[i],state])
    if tag=="history":
        np.testing.assert_allclose(before[[372,274],[1,0]],[46.63,32.83],atol=.005)
        require(np.all(after[649]==before[649]),"previous target drift")
    if tag=="subject":
        np.testing.assert_allclose(before[49,2],24.16,atol=.005)
    return summary,detail

def replay(details):
    # Cross-check against exported results rather than just trusting the cached arrays.
    lookup={(r[0],r[1],r[3],r[4]):r for r in details}
    require(len(lookup)==len(details),"duplicate record")
    checked=0
    with (DOCS/"Pairs-17.csv").open() as stream:
        for old in csv.DictReader(stream):
            tag=old["group"]
            number=int(old["photo_index"])
            if tag in ("prior","current","check"):
                number+=1000*("prior","current","check").index(tag)
                tag="history"
            record=lookup[tag,number,old["side"],"heading" if old["metric"]=="heading" else "elbow_2d"]
            if old["status"]=="missing":
                require(record[-1]=="missing","missing projection lost")
            else:
                require(abs(float(old["error_after"])-record[-3])<1e-8,"wrong prior projection")
            checked+=1
    for tag,file in zip(ARCHIVE,("Rehabilitation","Bend","Held")):
        with (DOCS/f"{file}-17.csv").open() as stream:
            for i,old in enumerate(csv.DictReader(stream)):
                r=lookup[tag,i//2,old["side"],"elbow_3d"]
                require(r[2]==old["person"],"wrong person")
                np.testing.assert_allclose(r[-3],float(old["new_error_3d"]),atol=1e-8,equal_nan=True)
                checked+=1
    require(checked==2388,"incomplete prior replay")
    print("Checked",checked,"prior metric records, including missing readings.")

def main(mode):
    audit_inputs()
    summary,detail=[],[]
    for tag in ALL:
        ss,dd=evaluate(tag,mode)
        summary.extend(ss)
        detail.extend(dd)
    replay(detail)
    for axis in AXES:
        a,c=np.asarray([[r[-3],r[-2]] for r in detail if r[4]==axis]).T
        row=metric("total","selected",axis,a,c)
        summary.append(row)
        print(axis,row[3:9],"max",row[12],row[17],"over",row[13],row[18],flush=True)
    write_csv("Pairs-18.csv","batch image subject side axis reference old new old_error new_error result",detail)
    write_csv("Comparison-18.csv","batch variant axis arms paired missing better worse same "
              "mean_old median_old p95_old max_old ge9_old mean_new median_new p95_new max_new ge9_new",summary)
    require(not any(r[-1]=="worse" for r in detail),"regression detected, reject")
    print("No paired increases. Every observed error < 9:",all(r[-2]<9 for r in detail if r[-1]!="missing"))

if __name__=="__main__":
    import sys
    main(sys.argv[1] if len(sys.argv)>1 else "flexion")
