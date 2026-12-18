"""Reproduce the frozen V16 method and pair with new high-resolution detections."""
import json
import numpy as np
from arm16 import DB, OUT as ORIGINAL, PRIOR, CURRENT, CHECK, DETECTORS, CROPS, POINTS, SIDES
from arm16 import angles, errors, records, rescue, require, landmarks
from confidence16 import scores, decision
from anchor16 import fallback

OUT=DB/"study17"
NEW=(("pose17",101,"4a0066196b5bdc46fae56686743339acc06bf6fb5734249348284d2e1cda04c8"),)
FINAL=(("pose17check",89,"3f10f861b2fd11f5b3ac07afa9ebef5a65309aab61f832aca1237c3110a36080"),)
REHAB=(("subject17",48,"5ec94c234bec3155048c2ca9a6709e6ba2e509fbc6c7f7bb6416f5449c1bd904"),)
BEND=(("bend17",18,"5a3a0b84c1596f25c7e69dff2a0c1fecaed5bb3e644a61b5e74c6d654744157d"),)
HELD=(("final17",12,"e73071bb01723307ae9882221131cc28ed004902a7da251640d9aa9ee45f6efb"),)
TESTS={"prior":PRIOR,"current":CURRENT,"check":CHECK,"trial":NEW,"confirm":FINAL,"subject":REHAB,"bend":BEND,"final":HELD}
OLD=("prior","current","check")
COUNT=dict(prior=295,current=270,check=98,trial=154,confirm=143,subject=96,bend=36,final=24)
read=lambda path:json.loads(path.read_bytes())


def prior_result(phase,images,*,detector_folder=None,alternate_file=None):
    if phase in OLD:
        with np.load(ORIGINAL/f"{phase}-arms.npz",allow_pickle=False) as d:
            data={key:d[key] for key in d.files}
        with np.load(ORIGINAL/f"{phase}-anchor.npz",allow_pickle=False) as d:
            data["baseline"]=d["new"]
        return data
    tag={"trial":"current","confirm":"check"}.get(phase,phase)
    folder=detector_folder or DB/"body17"/tag
    methods=(*DETECTORS,*CROPS)
    matrices=[read(folder/(k+".json")) for k in methods]
    alt=read(alternate_file or DB/"posealt17"/f"{tag}.json")
    names=set(r["file"] for r in images)
    require(all(set(f)==names for f in matrices+[alt]),"incomplete detectors")
    pts=[];opposite=[];forearm=[];side=[];groups=[];sizes=[];targets=[];raw=[]
    for i,r in enumerate(images):
        arms=[landmarks(r,s,matrices,alt,methods) for s in SIDES]
        for arm in r["arms"]:
            s=SIDES.index(arm["side"])
            pts.append(arms[s][0])
            opposite.append(arms[1-s][0])
            forearm.append(arms[s][1])
            side.append(s)
            groups.append(i)
            sizes.append([r["width"],r["height"]])
            targets.append([arm[k] for k in POINTS])
            raw.append([[[alt[r["file"]][turn][SIDES[which]][key] for key in POINTS]
                         for turn in ("normal","flip")] for which in (s,1-s)])
    candidates=angles(np.array(pts))
    old,chosen=rescue(candidates[:,:4])
    data=dict(pts=np.array(pts),opposite=np.array(opposite),forearm=np.array(forearm),
              chosen=chosen,old=old,candidates=candidates,side=np.array(side),groups=np.array(groups),
              targets=np.array(targets),sizes=np.array(sizes),truth=angles(np.asarray(targets)))
    v16,_=decision(data,scores(data,"current"))
    data["baseline"]=fallback(data["pts"],old,chosen,v16["conservative"],np.asarray(raw))[0]
    require(np.array_equal(np.isfinite(old),np.isfinite(data["baseline"])),"baseline coverage changed")
    return data


def prepare(phase):
    images=records(TESTS[phase])
    d=prior_result(phase,images)
    require(len(d["baseline"])==COUNT[phase],"changed group size")
    pose=read(OUT/f"{phase}-large.json")
    require(set(pose)=={r["file"] for r in images},"missing high-resolution frames")
    large=[]
    for i,s in zip(d["groups"],d["side"]):
        a=pose[images[i]["file"]]
        v=np.full((2,3,3),np.nan) if a is None else np.array(a)[:,np.array([5,7,9])+s]
        large.append(v)
    d["large"]=np.stack(large)
    np.savez(OUT/f"{phase}-data.npz",**d)
    print(phase,len(images),len(large),int(np.isfinite(d["baseline"][:,0]).sum()),flush=True)


def join(phases):
    parts=[]
    for t in phases:
        with np.load(OUT/f"{t}-data.npz",allow_pickle=False) as f:
            parts.append({k:f[k] for k in ("baseline","pts","truth","large","chosen","targets","sizes","side","groups")})
    for i,d in enumerate(parts):
        d["groups"]=d["groups"]+i*1000
    return {k:np.concatenate([part[k] for part in parts]) for k in parts[0]}


if __name__=="__main__":
    import sys
    for tag in sys.argv[1:]:
        prepare(tag)
