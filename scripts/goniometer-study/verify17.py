"""Audit unchanged coverage and every paired difference, including the subject-coded test."""
import hashlib,json
from collections import Counter
from pathlib import Path
import numpy as np
from audit17 import evaluate,compare,report,write
from batch17 import require,records,TESTS,join,OUT,DB,OLD
from arm16 import angles
from limit17 import limit_bend

ROOT=DB.parent
HERE=Path(__file__).resolve().parent
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest().upper()
read=lambda p:json.loads(p.read_bytes())
METHOD="limited_bend"

def person_metrics(d,preds,people,phase):
    path=DB/(phase+"17")/"manifest3d.json"
    digest,n={
        "subject":("FE875AD7268EF866E9708677C30D4E68FEF3B3CA6A8FEB571B628D8750397B78",8),
        "bend":("80E47D0EAB5355810D049011627F75FBB41431ECCCDE666A29A3DF1FC04A41A1",3),
        "final":("473BF1217D4DB67B6A4B04EC4D8064D127CD7C8AECFC98CD0CFE3A07B6806B86",2),
    }[phase]
    require(sha(path)==digest,"3D drift")
    refs=read(path)
    require(len(refs)==len(people)==6*n,"missing 3D")
    require(sorted(Counter(r["subject"] for r in refs).values())==[6]*n,"subject coverage")
    rows=[]
    for i,s in enumerate(people):
        r=refs[i]
        require(all(r[k]==s[k] for k in ("file","subject","frame_index","video")),"misaligned clip")
        for side,arm in enumerate(r["arms"]):
            j=2*i+side
            require(d["side"][j]==side and d["groups"][j]==i,"arm order")
            require(s["arms"][side]["side"]==arm["side"]==("left","right")[side],"side")
            sh,el,wr=[np.asarray(arm[k]) for k in ("shoulder","elbow","wrist")]
            u,v=el-sh,wr-el
            require(u.shape==v.shape==(3,) and np.linalg.norm(u)*np.linalg.norm(v)>0,"invalid 3D reference")
            ang=np.degrees(np.arctan2(np.linalg.norm(np.cross(u,v)),u@v))
            require(abs(ang-arm["elbow_bend_deg"])<1e-6,"3D angle")
            y=abs(d["truth"][j,1])
            old=abs(d["baseline"][j,1])
            candidate=abs(preds[METHOD][j,1])
            rows.append([s["subject"],i%6,arm["side"],ang,y,old,candidate,abs(y-ang),
                         abs(old-ang),abs(candidate-ang),abs(old-y),abs(candidate-y)])
    metrics=np.asarray([r[3:] for r in rows])
    for k in range(2):
        m=metrics[k::2]
        valid=np.isfinite(m[:,6])
        print(("left","right")[k],"available",valid.sum(),"of",len(m),
              "mean,max,>=9,paired worse for 3D",
              np.nanmean(m[:,6]),np.nanmax(m[:,6]),(m[:,6]>=9).sum(),(m[:,6]>m[:,5]).sum(),
              "max projected-vs-spatial",m[:,4].max(),
              "2D",np.nanmean(m[:,8]),np.nanmax(m[:,8]),(m[:,8]>=9).sum())
    write(dict(subject="Rehabilitation",bend="Bend",final="Held")[phase],"person bin side reference_3d reference_2d old new projection_gap "
          "old_error_3d new_error_3d old_error_2d new_error_2d",rows)
    return int((metrics[:,6]>metrics[:,5]).sum())

def check_locks():
    # An unchanged heading limits only moderate bend corrections. Check
    # both signs, a changed heading, a large correction and a missing arm.
    original=np.array([[10,40],[10,-40],[10,50],[10,15],[10,50],[np.nan,np.nan]])
    proposed=np.array([[10,60],[10,-60],[10,30],[10,60],[11,30],[np.nan,np.nan]])
    expected=np.array([[10,49],[10,-49],[10,41],[10,60],[11,30],[np.nan,np.nan]])
    np.testing.assert_equal(limit_bend({"baseline":original},proposed),expected)
    lock=(DB/"angle9/release.lock").read_text(encoding="utf-8-sig").splitlines()
    require(lock==[sha(ROOT/"lib"/(n+".ts")) for n in ("geometry","landmarkers","tracking")],"live estimation changed")
    models=[OUT/f"trust{j}.npz" for j in range(5)]
    for filename,method in [("pretrial","extended"),("presubject","heading_vote"),("prefinal",METHOD)]:
        frozen=(OUT/(filename+".txt")).read_text(encoding="utf-8-sig").splitlines()
        require(frozen[0]==method and frozen[1]==sha(HERE/"trust17.py"),"primary estimate changed")
        if filename=="presubject":
            require(frozen[2]==sha(HERE/"agreement17.py"),"additional rule changed")
        if filename=="prefinal":
            require(frozen[2:4]==[sha(HERE/name) for name in ("agreement17.py","limit17.py")],"final rule changed")
        require(frozen[-5:]==[sha(p) for p in models],"network changed")
    require(sha(OUT/"model.onnx")==read(OUT/"source.json")["weights_sha"].upper(),"backbone changed")
    hist=join(OLD)
    with np.load(OUT/"grouped.npz",allow_pickle=False) as split:
        group=split["groups"]
        require(np.array_equal(hist["groups"],group),"fold order")
        require(len(set(group))==433,"photo count")
        require(len(set(zip(group,split["fold"])))==433,"fold leakage")
    for k in OLD:
        with np.load(DB/"study16"/f"{k}-anchor.npz",allow_pickle=False) as ref:
            require(np.array_equal(join([k])["baseline"],ref["new"],equal_nan=True),"prior result drift")

def main():
    phases=["history","trial","confirm","subject","bend","final"]
    rows={stage:records(parts) for stage,parts in TESTS.items()}
    photos=sum(rows.values(),[])
    require(len(set(r["sha256"] for r in photos))==len(photos)==701,"reused photograph")
    require(len(set(r["file"] for r in photos))==701,"image id collision")
    groups=[{r["subject"] for r in rows[k]} for k in ("subject","bend","final")]
    require(len(set.union(*groups))==9 and groups[1].isdisjoint(groups[2]),"subject overlap within Ex2")
    check_locks()
    report(METHOD,phases)
    allerrors=[]
    worse3d=0
    for phase in phases:
        d,pred,info,series=evaluate(phase)
        expected=[]
        for name in (OLD if phase=="history" else [phase]):
            for image in rows[name]:
                expected.extend([[a[k] for k in ("shoulder","elbow","wrist")] for a in image["arms"]])
        require(np.array_equal(expected,d["targets"]),"misaligned references")
        np.testing.assert_allclose(d["truth"],angles(np.asarray(expected)),atol=1e-8)
        a,b=compare(d,pred[METHOD])
        if phase=="history":
            j=np.flatnonzero(series=="check")[84]
            require(rows["check"][d["groups"][j]%1000]["file"]=="000000480747.jpg"
                    and d["side"][j]==0,"wrong target")
            np.testing.assert_allclose(a[j],[42.70221052,42.65429207],atol=1e-6)
            np.testing.assert_allclose(b[j],[.06710189,.68330962],atol=1e-6)
        if phase in ("subject","bend","final"):
            worse3d+=person_metrics(d,pred,rows[phase],phase)
        allerrors.append(np.array([a,b]))
    old,new=np.concatenate(allerrors,axis=1)
    print("all",len(new),"arms, paired",np.isfinite(new).sum(0),"improved",(new<old).sum(0),
          "worse",(new>old).sum(0),"missing",np.isnan(new).sum(0),
          ">=9",(new>=9).sum(0),"max",np.nanmax(new,0))
    require(not np.any(new>old) and not worse3d,"reject candidate due to regression")
    print("Paired regression checks passed. All projected errors below 9:",bool(np.nanmax(new)<9))

if __name__=="__main__":
    main()
