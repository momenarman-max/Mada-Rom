"""Exploratory secondary check on incomplete trios. Never creates missing readings."""
import numpy as np
import csv
from test_light16 import OUT, OLD, ROOT, external, require, summarize, cv2
from split15 import PALM, ORIGINAL, PREV
from body_skin14 import PREV as V13


def singleton(old, studio, learned):
    second=learned[:,1:4]
    votes=np.column_stack([np.median(studio,1),np.median(second,1)])
    agree=(np.ptp(studio,axis=1)<3)&(np.ptp(second,axis=1)<3)&(np.ptp(votes,axis=1)<3)
    missing=np.isfinite(old).sum(1)==1
    shift=votes.mean(1,keepdims=True)-old
    change=(abs(shift)>12)&(agree&missing)[:,None]
    return np.where(change,old+.85*shift,old)


def historical():
    old=[];people=[];studio=[];learned=[];truth=[]
    for group in ("prior","additional"):
        with np.load(OUT/f"palm-{group}.npz",allow_pickle=False) as d:
            old.extend(d["new"])
            truth.extend(d["truth"])
            people.extend(d["people"])
    with np.load(PREV/"studio-dev.npz",allow_pickle=False) as d:
        learned.extend(d["angles"])
        require(list(d["people"])==people[:130],"order of studio cases")
    ids=[]
    for key in ORIGINAL:
        with np.load(V13/f"{key}-guard.npz",allow_pickle=False) as d:
            ids.extend(d["subjects"])
            studio.extend(d["studio"])
    for file in [*(PREV/f"{k}-predictions.npz" for k in PALM if k not in ORIGINAL),
                 OLD/"additional6-predictions.npz",OUT/"additional6-predictions.npz"]:
        with np.load(file,allow_pickle=False) as d:
            ids.extend(d["people"])
            studio.extend(d["studio"])
            learned.extend(d["learned"])
    require(ids==people and len(ids)==597,"missing or misaligned estimates")
    q=singleton(np.array(old),np.array(studio),np.array(learned))
    return np.array(people),np.array(truth),np.array(old),q


def last():
    info=external(OUT/"last","last6",69,"16cb4ec385e8f3c86606b11e50ec5d2e9ac0df3d1c3eef13599820cecbde7bcf",
                  "ade3ae3659f3a8066289b7e0c4a9f6362b81d837d9579ae32613326c3edaec2e")
    ids,y,old,new=info
    with np.load(OUT/"last6-predictions.npz",allow_pickle=False) as d:
        q=singleton(new,d["studio"],d["learned"])
    return info,(ids,y,new,q),(ids,y,old,q)


if __name__=="__main__":
    cv2.setNumThreads(1)
    old=historical()
    primary,special,both=last()
    rows=[summarize(label,values) for label,values in (("late_dev",old),("last_dual",primary),
          ("last_single",special),("last_all",both))]
    with (ROOT/"docs/Confirmation-16.csv").open("w",encoding="utf-8-sig",newline="") as dest:
        out=csv.DictWriter(dest,fieldnames=list(rows[0]))
        out.writeheader()
        out.writerows(rows)
    for row in rows:
        print(*row.values())
    require(not any(row["worsened"] for row in rows),"reject branch due to regression")
