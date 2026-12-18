"""Retrospective tuning on HGR2B. Test HGR2A and HGR1 without refitting.
The published photos are single frames. Assess just the shift in the forearm
axis caused by changing the mask. Use one test for every usable wrist band.
"""
import csv
import numpy as np
from skin import WORK, sample, measure, require
from wrist import ROOT


def correct_edges(old, probabilities):
    plausible = probabilities[:,1:4]
    nearest = np.clip(old,plausible.min(1, keepdims=True),plausible.max(1, keepdims=True))
    separation = np.abs(nearest-old)
    # A restrictive skin threshold can shrink the arm asymmetrically.
    # Intervene only if shrinking the region increases the discrepancy,
    # or another threshold loses the axis. Never fabricate a missing axis.
    unstable = (~np.isfinite(old).all(1,keepdims=True) |
                (separation[:,2:] > separation[:,:1]+2))
    return np.where(unstable & (separation>4), old+.75*(nearest-old),old)


def green_background(codes, valid):
    # This color model was fitted on green-background HGR2B only.
    red,green,blue = codes%32, codes//32%32, codes//1024
    sides = np.r_[0:32,259:291]
    visible = valid[:,:,sides]
    support = ((green>red)&(green>blue))[:,:,sides] & visible
    return (support.sum((1,2)) >= .5*visible.sum((1,2))) & visible.any(axis=(1,2))


def evaluate(group, names, angles, votes, allowed):
    ref,old = angles[:,:1],angles[:,1:]
    trial = correct_edges(old,votes)
    proposed = np.where(allowed[:,None],trial,old)
    require(np.array_equal(np.isfinite(proposed),np.isfinite(old)), "coverage changed")
    diff = abs(proposed-ref)-abs(old-ref)
    rows = []
    for j, setting in enumerate((18,22,26)):
        valid = np.isfinite(diff[:,j])
        old_error, new_error = abs(old[valid,j]-ref[valid,0]), abs(proposed[valid,j]-ref[valid,0])
        ids = [name.split("_")[-2] for name in names[valid]]
        raw_error = abs(trial[valid,j]-ref[valid,0])
        row = dict(group=group,setting=setting,images=len(names),people=len(set(name.split("_")[-2] for name in names)),
                   eligible=int(allowed.sum()),unguarded_max=raw_error.max(),unguarded_worse=int((raw_error>old_error+1e-9).sum()),
                   valid_reference=int(np.isfinite(ref).sum()), common=int(valid.sum()),common_people=len(set(ids)),
                   before_max=old_error.max(),after_max=new_error.max(),before_mae=old_error.mean(),after_mae=new_error.mean(),
                   before_ge9=int((old_error>=9).sum()),after_ge9=int((new_error>=9).sum()),
                   better=int((diff[:,j]<-1e-9).sum()),worse=int((diff[:,j]>1e-9).sum()))
        print(group,setting, row["common"], row["common_people"],round(row["before_max"],3),
              round(row["after_max"],3),row["better"],row["worse"],row["after_ge9"],flush=True)
        rows.append(row)
    np.savez(WORK/f"{group}_evaluated.npz",names=names,angles=angles,votes=votes,trial=trial,proposed=proposed,allowed=allowed)
    return rows


def main():
    with np.load(WORK/"hgr2b_folds.npz",allow_pickle=False) as f:
        names,codes,_,valid,_ = sample("hgr2b")
        require(np.array_equal(names,f["names"]), "fold ordering")
        rows = evaluate("hgr2b",f["names"],f["angles"],f["votes"],green_background(codes,valid))
    model = np.load(WORK/"color.npy",allow_pickle=False)
    for group in ["hgr2a","hgr1"]:
        names,codes,_,allowed,angles = sample(group)
        votes = measure(model,codes,allowed)
        rows.extend(evaluate(group,names,angles,votes,green_background(codes,allowed)))
    with (ROOT/"docs/Edges-12.csv").open("w",newline="",encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


if __name__ == "__main__":
    main()
