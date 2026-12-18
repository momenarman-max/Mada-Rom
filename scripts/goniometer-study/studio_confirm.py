"""Confirm the guarded rule on two more cohorts. Keep the first 30-person result."""
import csv
import numpy as np
import cv2
from wrist import ROOT,require
from studio_skin import SETS,records,new_people,load_model,infer,axes,studio_rule,DEST

EXTRA={
    "blind3":(3,20,"c9b458a72a6a4f83d3f0394f1be583e1cd531d9e69a17ae495c466ae31a1afaf"),
    "blind6":(1,20,"5c235958c27ba08f17d03ccbf09e3b16973d657634067a0cedb70af609bd8c2a"),
}


def guarded(old,studio,general):
    proposal=studio_rule(old,studio)
    direction=np.median(general,axis=1,keepdims=True)-old
    allow=np.isfinite(old).all(1,keepdims=True)&(direction*(proposal-old)>0)
    return np.where(allow,proposal,old)


def run():
    cv2.setNumThreads(1)
    seen=set()
    rows=[]
    SETS.update(EXTRA)
    for k in ["palm","reserve","holdout","blind3","blind6"]:
        if k in EXTRA:
            x,valid,people=records(k)
            maps=np.mean([infer(x,load_model(DEST/f"studio{n}.npz")) for n in range(5)],axis=0)
            votes=axes(maps,valid)
            _,ids,old,general,y=new_people(k)
            require(np.array_equal(ids,people),"unexpected order")
        else:
            with np.load(DEST/f"{k}-results.npz",allow_pickle=False) as general_data:
                ids,old,general,y=(general_data[n] for n in ("subjects","old","votes","truth"))
            with np.load(DEST/f"{k}-studio.npz",allow_pickle=False) as studio:
                votes=studio["votes"]
        require(not seen.intersection(ids) and len(set(ids))==len(ids),"reused person")
        seen.update(ids)
        z=guarded(old,votes,general)
        require(np.array_equal(np.isfinite(z),np.isfinite(old)),"coverage drift")
        np.savez(DEST/f"{k}-guard.npz",subjects=ids,truth=y,old=old,general=general,studio=votes,new=z)
        prev=abs(old-y[:,None])
        err=abs(z-y[:,None])
        common=np.isfinite(err)
        row=dict(group=k,people=len(ids),reference=int(np.isfinite(y).sum()),
                 common_people=int(common.any(1).sum()),comparisons=int(common.sum()),
                 before_max=np.nanmax(prev),after_max=np.nanmax(err),
                 before_ge9=int((prev>=9).sum()),after_ge9=int((err>=9).sum()),
                 improved=int((err<prev-1e-9).sum()),worse=int((err>prev+1e-9).sum()))
        print(k,row["common_people"],row["comparisons"],round(row["before_max"],2),round(row["after_max"],2),
              row["before_ge9"],row["after_ge9"],row["improved"],row["worse"])
        rows.append(row)
    require(len(seen)==130,"coverage")
    with (ROOT/"docs/Confirmation-13.csv").open("w",newline="",encoding="utf-8-sig") as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


if __name__=="__main__":
    run()
