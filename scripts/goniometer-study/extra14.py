"""Further HGR-only hypotheses. Never mix development and independent test metrics."""
import csv
import sys
import numpy as np
from fusion14 import proposals, SEG, OUT, ROOT, DATASETS, require


def alternatives(k):
    with np.load(OUT/f"{k}-scores.npz",allow_pickle=False) as src:
        z, y, old = src["new"], src["truth"][:, None], src["old"]
    with np.load(SEG/f"{k}-angles.npz",allow_pickle=False) as segment:
        sem = segment["u"][:,1:-1]
        require(np.array_equal(segment["y"], y, equal_nan=True), "semantic reference mismatch")
        require(np.array_equal(segment["p"], old, equal_nan=True), "semantic order mismatch")
    v, c, s = (np.load(OUT/f"{k}-{tag}-angles.npy", allow_pickle=False)
               for tag in ("fusion","context","shade"))
    voted = dict(proposals(v, z, c, s))
    # Retrospective additional gate. Nine thresholds from 0.1 to 0.9 must agree.
    med = np.median(sem, axis=1, keepdims=True)
    agree = (np.ptp(sem, axis=1, keepdims=True) <= 3) & (abs(med-z) > 10)
    pooled = voted["consensus"]
    voted["strict"] = np.where(agree, (z+med)/2, z)
    voted["combined"] = np.where(agree & (pooled == z), (z+med)/2, pooled)
    np.savez(OUT/f"{k}-exploratory.npz", **voted)
    for variant, q in voted.items():
        require(np.array_equal(np.isfinite(q),np.isfinite(z)), "lost measurements")
        err, primary, start = [abs(a-y) for a in (q, z, old)]
        yield dict(group=k, method=variant, pairs=int(np.isfinite(err).sum()),
                   maximum=float(np.nanmax(err)), mean=float(np.nanmean(err)),
                   ge9=int((err>=9).sum()), ge9_images=int((err>=9).any(1).sum()),
                   improved_vs14=int((err<primary).sum()), worse_vs14=int((err>primary).sum()),
                   improved_vs13=int((err<start).sum()), worse_vs13=int((err>start).sum()),
                   changed_without_reference=int(((abs(q-old)>0) & ~np.isfinite(y)).sum()))


if __name__ == "__main__":
    keys = [k for k in DATASETS if k in sys.argv] or DATASETS
    rows = [r for k in keys for r in alternatives(k)]
    for row in rows:
        if row["method"] in ("consensus", "combined"):
            print(*row.values())
    if len(keys) == len(DATASETS):
        with (ROOT / "docs/Fusion-14.csv").open("w", encoding="utf-8-sig", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=list(rows[0]))
            writer.writeheader()
            writer.writerows(rows)
        for row in rows:
            if row["method"] == "combined":
                require(row["worse_vs13"] == row["worse_vs14"] == 0,
                        f"Reject exploratory combination on {row['group']}")
        print("Retrospective only. No release decision based on development images.")
