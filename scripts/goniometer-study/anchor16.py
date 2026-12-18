"""Exploratory joint-specific fallback, following the first transfer evaluation.
No annotation or sample ID is passed to the estimator.
"""
import json
import numpy as np
from arm16 import DB, OUT, SIDES, POINTS, angles, errors, require, records, PRIOR, CURRENT


def raw_alternate(phase,items,groups,sides):
    table=json.loads((DB/"posealt16"/(phase+".json")).read_bytes())
    return np.asarray([[[[table[items[i]["file"]][turn][SIDES[which]][key] for key in POINTS]
                         for turn in ("normal","flip")]for which in (side,1-side)]
                       for i,side in zip(groups,sides)])


def fallback(pts,original,chosen,prior,raw):
    same=raw[:,0]
    conf=same[:,:,:,2].min(1)
    alt=same[:,:,:,:2].mean(1)
    primary=pts[np.arange(len(pts)),chosen,:,:2]
    def distance(u,v):
        return np.linalg.norm(u-v,axis=-1)
    length=distance(primary[:,2],primary[:,1])
    upper=distance(primary[:,0],primary[:,1])
    stable=distance(same[:,0,:,:2],same[:,1,:,:2])
    ready=np.isfinite(original).all(1)&(prior==original).all(1)
    # Foreshortened upper arm, with the elbow and forearm re-localized to
    # the same points. Only replace the upper-arm direction in this case.
    delta=distance(primary,alt)
    corroborated=(delta[:,1]<.15*length)&(delta[:,2]<.15*length)
    shoulder=primary.copy()
    shoulder[:,0]=alt[:,0]
    upper_vote=angles(shoulder)
    upper_fix=(ready&(upper<length*.4)&corroborated&(conf.min(1)>.5)
               &(stable[:,0]<.2*length)&(errors(upper_vote,original)[:,1]>35)
               &(distance(alt[:,0],primary[:,1])>upper*1.25))
    # Contradictory wrist assignments in a crossed pose. Both external passes
    # must place the old wrist much nearer the opposite arm than the chosen one.
    other=raw[:,1,:,2,:2]
    closer=distance(other,primary[:,None,2]).max(1)<.4*length
    base=alt.copy()
    base[:,1]=primary[:,1]
    redirected=angles(base)
    span=distance(base[:,0],base[:,1])
    dist=distance(base[:,2],base[:,1])
    wrist_fix=(ready&closer&(stable[:,2]<.25*length)&(stable[:,0]<.35*length)
               &(conf[:,1]<.35)&(conf[:,0]>.25)&(conf[:,2]>.25)
               &(raw[:,1,:,2,2].min(1)>.35)&(span*3>dist)&(dist*3>span)
               &(dist>.5*length)&(dist<2*length)&(errors(redirected,original)[:,0]>90))
    result=np.where(upper_fix[:,None],upper_vote,prior)
    return np.where(wrist_fix[:,None],redirected,result),upper_fix,wrist_fix


def check(phase,parts):
    with np.load(OUT/f"{phase}-arms.npz",allow_pickle=False) as d:
        f=np.load(OUT/f"arm-{phase}-audit.npz",allow_pickle=False)
        raw=raw_alternate(phase,records(parts),d["groups"],d["side"])
        q,upper,wrist=fallback(d["pts"],d["old"],d["chosen"],f["conservative"],raw)
        require(np.array_equal(np.isfinite(q),np.isfinite(d["old"])),"availability changed")
        a=errors(d["old"],d["truth"])
        b=errors(q,d["truth"])
        c=errors(f["conservative"],d["truth"])
        print(phase,"shoulder",upper.sum(),"wrist",wrist.sum(),"better",(b<a).sum(0),
              "worse",(b>a).sum(0),"peak",np.nanmax(b,0))
        print("differences from conservative",c[upper|wrist].round(2),b[upper|wrist].round(2))
        np.savez(OUT/f"{phase}-anchor.npz",new=q,upper=upper,wrist=wrist)
        return q


if __name__=="__main__":
    check("prior",PRIOR)
    check("current",CURRENT)
