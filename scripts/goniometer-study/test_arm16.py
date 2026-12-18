"""Report every variant against study 15 projected angles. No pooled clinical metrics."""
import csv
import numpy as np
from arm16 import OUT, ROOT, require, errors, pack, records, PRIOR, CURRENT
from confidence16 import scores, decision


def evaluate(phase):
    with np.load(OUT/f"{phase}-arms.npz",allow_pickle=False) as d:
        quality=scores(d,phase)
        variants,review=decision(d,quality)
        base=d["old"]
        target=d["truth"]
        groups=d["groups"]
    np.savez(OUT/f"arm-{phase}-audit.npz",quality=quality,review=review,truth=target,old=base,**variants)
    prev=errors(base,target)
    rows=[]
    for variant,estimate in variants.items():
        require(np.array_equal(np.isfinite(base),np.isfinite(estimate)),"changed availability")
        diff=errors(estimate,target)
        for axis,title in enumerate(("forearm","elbow")):
            a,b=prev[:,axis],diff[:,axis]
            active=np.isfinite(a)
            rows.append(dict(group=phase,model=variant,metric=title,attempts=len(a),
                        paired=int(active.sum()),missing=int((~active).sum()),images=len(np.unique(groups[active])),
                        improved=int((b<a).sum()),worse=int((b>a).sum()),
                        prior_ge9=int((a>=9).sum()),new_ge9=int((b>=9).sum()),
                        prior_max=float(np.nanmax(a)),new_max=float(np.nanmax(b)),
                        prior_mean=float(np.nanmean(a)),new_mean=float(np.nanmean(b))))
    return rows


def run():
    photos=records(PRIOR+CURRENT)
    require(len({r["sha256"] for r in photos})==len({r["file"] for r in photos})==372,"duplicate")
    pack("current")
    rows=evaluate("prior")+evaluate("current")
    with (ROOT/"docs/Projection-16.csv").open("w",encoding="utf-8-sig",newline="") as dest:
        out=csv.DictWriter(dest,fieldnames=list(rows[0]))
        out.writeheader()
        out.writerows(rows)
    for r in rows:
        if r["group"]=="current":
            print(r["model"],r["metric"],r["paired"],r["improved"],r["worse"],r["new_ge9"],round(r["new_max"],2))


if __name__=="__main__":
    run()
