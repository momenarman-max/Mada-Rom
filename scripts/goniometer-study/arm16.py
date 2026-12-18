"""Build research-only arm candidates. No references are used for tracking or cropping."""
import cv2
import json
import numpy as np
from body15 import ROOT, require, checksum, MANIFEST, DETECTORS, POINTS, rescue, wrap
from light16 import OUT

DB=ROOT/".tools"
PRIOR=(("pose15",141,MANIFEST),("pose15extra",58,"6ce51840002ac9b2c886b2da35e191c4524b2c03ce14db7f605359de8b9d1cde"))
CURRENT=(("pose16",173,"ce12af0347d3f7be5bb1fea4db3835bc49d00510b4ac7ee9738d1144048fe505"),)
CHECK=(("pose16check",61,"0ab0f8d98ce8eacde1e8543f182d1e2b540164c6d3aa73d15caeba2dca535c66"),)
CROPS=("full-zoom","heavy-zoom","full-wide","heavy-wide")
SIDES=("left","right")


def records(partitions):
    records=[]
    for tag,n,sha in partitions:
        folder=DB/tag
        path=folder/"manifest.json"
        require(checksum(path)==sha,"cohort changed")
        rows=json.loads(path.read_bytes())
        require(len(rows)==n,"incomplete manifest")
        for row in rows:
            require(checksum(folder/row["file"])==row["sha256"],"changed image")
        records.extend(rows)
    return records


def load_poses(phase,rows,methods):
    matrices=[]
    folder=DB/"body16"/phase
    refs={r["file"] for r in rows}
    for name in methods:
        if phase=="prior" and name in DETECTORS:
            table={}
            for tag in ("body15","body15extra"):
                table.update(json.loads((DB/tag/f"{name}.json").read_bytes()))
        else:
            table=json.loads((folder/f"{name}.json").read_bytes())
        require(set(table)==refs,"incomplete pose export")
        matrices.append(table)
    alt=json.loads((DB/"posealt16"/f"{phase}.json").read_bytes())
    require(set(alt)==refs,"incomplete alternate export")
    return matrices,alt


def landmarks(r,side,tables,alt,methods):
    fn,w,h=r["file"],r["width"],r["height"]
    other=SIDES[1-SIDES.index(side)]
    values=[]
    for name,poses in zip(methods,tables):
        f=poses[fn]
        require((w,h)==(f["width"],f["height"]),"image dimensions")
        if f["status"]!="ok" or len(f["poses"])!=1:
            values.append(np.full((3,3),np.nan))
            continue
        mirror="mirror" in name
        which=f["poses"][0][other if mirror else side]
        pts=[]
        for key in POINTS:
            p=which[key]
            x,y=(1-p["x"] if mirror else p["x"])*w,p["y"]*h
            pts.append([x,y,min(p["visibility"],p["presence"])])
        values.append(pts)
    for mode in ("normal","flip"):
        values.append([alt[fn][mode][side][key] for key in POINTS])
    a=np.array(values)
    L=np.linalg.norm(np.diff(a[:,:,:2],axis=1),axis=2)
    inside=((a[:,:,0]>0)&(a[:,:,0]<w)&(a[:,:,1]>0)&(a[:,:,1]<h)).all(1)
    # SimCC localization scores and landmark visibility are on different scales.
    cutoff=np.array([.65]*len(methods)+[.35,.35])
    use=inside&(L.min(1)>=max(6,.018*min(w,h)))&(a[:,:,2].min(1)>=cutoff)
    a[~use]=np.nan
    # A separate fallback for forearm-direction flips requires strong support at
    # wrist and elbow even if only the shoulder localization is weak.
    alt=np.asarray(values[-2:])
    good=(inside[-2:]&(L[-2:].min(1)>=max(6,.018*min(w,h)))&
          (alt[:,0,2]>=.15)&(alt[:,1:,2].min(1)>=.35))
    alt[~good]=np.nan
    return a,alt


def angles(pts):
    diff=np.diff(pts[...,:2],axis=-2)
    deg=np.degrees(np.arctan2(diff[...,1],diff[...,0]))
    return np.stack([deg[...,1],wrap(deg[...,1]-deg[...,0])],axis=-1)


def errors(pred,target):
    return np.stack([abs(wrap(pred[...,0]-target[...,0])),
                     abs(abs(pred[...,1])-abs(target[...,1]))],axis=-1)


def pack(phase,methods=DETECTORS+CROPS):
    old=phase=="prior"
    images=records({"prior":PRIOR,"current":CURRENT,"check":CHECK}[phase])
    tables,alt=load_poses(phase,images,methods)
    pts=[];opposite=[];labels=[];groups=[];targets=[];sizes=[];forearm=[]
    for i,r in enumerate(images):
        arms=[landmarks(r,side,tables,alt,methods) for side in SIDES]
        for entry in r["arms"]:
            s=SIDES.index(entry["side"])
            pts.append(arms[s][0])
            forearm.append(arms[s][1])
            opposite.append(arms[1-s][0])
            labels.append(s)
            groups.append(i)
            sizes.append((r["width"],r["height"]))
            targets.append([entry[key] for key in POINTS])
    pts=np.stack(pts)
    cand=angles(pts)
    z,which=rescue(cand[:,:4])
    truth=angles(np.array(targets))
    require(len(z)=={"prior":295,"current":270,"check":98}[phase],"arm count mismatch")
    if old:
        baseline=[np.load(DB/k/"evaluation.npz",allow_pickle=False) for k in ("body15","body15extra")]
        for key,x in (("truth",truth),("joint",z),("prediction",cand[:,:4])):
            require(np.allclose(x,np.concatenate([b[key] for b in baseline]),equal_nan=True,atol=1.e-9,rtol=0),key+" mismatch")
    np.savez(OUT/f"{phase}-arms.npz",pts=pts,opposite=opposite,side=labels,groups=groups,sizes=sizes,
             truth=truth,targets=targets,old=z,chosen=which,candidates=cand,forearm=forearm,methods=[*methods,"alt","alt-flip"])
    print(phase,len(images),len(pts),np.isfinite(z[:,0]).sum(),"usable baseline")


if __name__=="__main__":
    import sys
    cv2.setNumThreads(1)
    pack(sys.argv[1])
