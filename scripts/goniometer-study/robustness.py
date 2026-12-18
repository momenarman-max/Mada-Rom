"""Stress the post-hoc hypothesis. Nothing here authorizes use as a measurement.
Freeze the 3-frame 75th percentile rule and full fit-distance envelope before
scoring the remaining gaps. Gap frames are not independent, some were context.
"""
import csv
import json
import numpy as np

from guard import apply_gate, speed
from wrist import OUT, FRAMES, checksum, design, errors, extract, predict, references, require, split_ids
from sensitivity import proximity

FIT = np.concatenate([split_ids(k) for k in ("train", "dev")])
ABC = np.concatenate([split_ids(k) for k in "ABC"])
OTHER = np.setdiff1d(np.arange(len(FRAMES)), FIT)
GAPS = np.setdiff1d(OTHER, ABC)
CONTRASTS = (18, 22, 26)


def activity(x):
    return np.sqrt(np.convolve(speed(x)**2, np.ones(3)/3, mode="full")[:len(x)])


def fit_committee(x, y):
    from wrist import kernel
    config = json.loads((OUT / "crossfit.json").read_text(encoding="utf-8"))
    variants = x[None, :, :] if x.ndim == 2 else x.transpose(1, 0, 2)
    labels = np.tile(y, len(variants))
    models = []
    for c in config:
        feats = np.vstack([design(view, c["past"], c["weight"])[FIT] for view in variants])
        shift = feats.mean(0)
        centers = feats - shift
        offset = y.mean()
        coeff = np.linalg.solve(kernel(centers, centers, c["scale"])+c["reg"]*len(variants)*np.eye(len(labels)), labels-offset)
        cfg = c["past"], c["weight"], c["scale"], c["reg"]
        models.append((cfg, dict(centers=centers, coeff=coeff, offset=offset, shift=shift)))
    return models


def infer(x, history, models, margin):
    with np.load(OUT / "shape.npz", allow_pickle=False) as model:
        base = predict(x, (0, 0, 960, .01), model)
    votes = np.array([predict(x, cfg, weights) for cfg, weights in models])
    change = np.clip(base, votes.min(0), votes.max(0))
    velocity = activity(x)
    threshold = np.quantile(activity(history)[FIT], .75)
    candidate = apply_gate(base, change, velocity, threshold, margin)
    dmax = proximity(history, FIT, FIT).max()
    nearest = np.sqrt(np.maximum(0, (x*x).sum(1)[:, None]+(history[FIT]**2).sum(1)
                                  - 2*x @ history[FIT].T).min(1))
    return base, np.where(nearest <= dmax, candidate, base)


def report(block, contrast, lag, ids, ref, base, pred):
    truth = ref[ids+lag]
    b, p = base[ids], pred[ids]
    before, after = errors(b, truth), errors(p, truth)
    delta = abs(p-truth)-abs(b-truth)
    return dict(block=block, contrast=contrast, lag=lag, base_max=before["maximum"], **after,
                improved=int((delta < -1e-9).sum()), worse=int((delta > 1e-9).sum()),
                peak_frame=int(FRAMES[ids[np.argmax(abs(p-truth))]]))


def main():
    require(len(GAPS) == 19 and len(OTHER) == 180, "unexpected partition")
    require(checksum(OUT / "freeze.json") == "37d2894dd7975c87e7b8393d75f6a55adf5149e4a4cb233d60c67420578d644f",
            "unexpected selection")
    with np.load(OUT / "features.npz", allow_pickle=False) as f:
        history = f["x"]
    with np.load(OUT / "guarded.npz", allow_pickle=False) as f:
        margin = float(f["margin"])
    reference = references()[3:-3]
    models = fit_committee(history, reference[FIT])
    views, _ = extract(CONTRASTS)
    require(np.array_equal(views[:, 1], history), "repeat decode mismatch")
    augmented = fit_committee(views, reference[FIT])
    augmented_rows = []
    rows = []
    for i, contrast in enumerate(CONTRASTS):
        base, pred = infer(views[:, i], history, models, margin)
        _, altered = infer(views[:, i], history, augmented, margin)
        augmented_rows.append(report("augmented", contrast, 0, OTHER, reference, base, altered))
        for name, ids in [("A", split_ids("A")), ("B", split_ids("B")), ("C", split_ids("C")),
                          ("ABC", ABC), ("gaps", GAPS), ("remaining", OTHER)]:
            rows.append(report(name, contrast, 0, ids, reference, base, pred))
        if contrast == 22:
            with np.load(OUT / "audit.npz", allow_pickle=False) as audit:
                require(np.allclose(audit["comparator"], base[ABC], atol=1e-9, rtol=0), "wrong baseline")
            np.savez(OUT / "hypothesis.npz", frame=FRAMES[OTHER], base=base[OTHER], pred=pred[OTHER],
                     signed_display=reference[OTHER])
            common = OTHER[OTHER < len(reference)-3]
            for shift in (-3, -1, 0, 1, 3):
                rows.append(report("timing", contrast, shift, common, reference, base, pred))
    rows.extend(augmented_rows)
    with (OUT / "robustness.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    for row in rows:
        if row["block"] in ("remaining", "augmented"):
            print(row["block"], row["contrast"], row["lag"], row["n"], round(row["mae"],3),
                  round(row["maximum"], 3), row["missed"], row["improved"], row["worse"])


if __name__ == "__main__":
    main()
