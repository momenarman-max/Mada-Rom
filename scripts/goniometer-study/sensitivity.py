"""Sensitivity only. Report all previously inspected blocks, including null changes.
These rows are post hoc. Do not choose a production rule on these blocks.
"""
import csv
import numpy as np

from guard import speed
from wrist import FRAMES, LOOKBACK, OUT, errors, split_ids


def proximity(x, training, query):
    distances = ((x[query] ** 2).sum(1)[:, None] + (x[training] ** 2).sum(1)
                 - 2 * x[query] @ x[training].T)
    distances[abs(query[:, None]-training) <= LOOKBACK] = np.inf
    return np.sqrt(np.maximum(0, distances.min(axis=1)))


def main():
    with np.load(OUT / "features.npz", allow_pickle=False) as f:
        x = f["x"]
    with np.load(OUT / "audit.npz", allow_pickle=False) as audit:
        ref, base = audit["display"], audit["comparator"]
        test = audit["frame"] - FRAMES[0]
    with np.load(OUT / "guarded.npz", allow_pickle=False) as f:
        correction = f["prediction"]
    fit = np.concatenate([split_ids("train"), split_ids("dev")])
    novelty = proximity(x, fit, np.arange(len(x)))
    v = speed(x)
    rows = []
    for history in (1, 2, 3):
        activity = np.sqrt(np.convolve(v**2, np.ones(history)/history, mode="full")[:len(v)])
        for low in (0, .25, .5, .75, .9):
            threshold = np.quantile(activity[fit], low)
            for high in (.75, .9, .95, 1, None):
                limit = np.inf if high is None else np.quantile(novelty[fit], high)
                use = (activity[test] >= threshold) & (novelty[test] <= limit)
                proposed = np.where(use, correction, base)
                delta = abs(proposed-ref)-abs(base-ref)
                row = dict(history=history, activity_quantile=low, novelty_quantile=high,
                           speed_min=threshold, distance_max=limit, **errors(proposed, ref),
                           improved=int((delta < -1e-9).sum()), worse=int((delta > 1e-9).sum()),
                           peak_frame=int(FRAMES[test[np.argmax(abs(proposed-ref))]]))
                rows.append(row)
    with (OUT / "sensitivity.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    print("scenarios, below nine, no regressions, both", len(rows),
          sum(r["maximum"] < 9 for r in rows), sum(r["worse"] == 0 for r in rows),
          sum(r["maximum"] < 9 and not r["worse"] for r in rows))
    for rule in (lambda r: r["maximum"] < 9, lambda r: not r["worse"]):
        eligible = [r for r in rows if rule(r)]
        if eligible:
            print(min(eligible, key=lambda r: (r["worse"], r["maximum"], r["mae"])))


if __name__ == "__main__":
    main()
