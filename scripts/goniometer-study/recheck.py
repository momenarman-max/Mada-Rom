"""Exploratory re-analysis of the same blocks. They are no longer unseen.
All model parameters are chosen by blocked CV inside the first 130 fit frames.
"""
import csv
import json
import numpy as np

from wrist import OUT, LOOKBACK, design, errors, kernel, references, require, split_ids


def learners(history, target):
    """One candidate per representation, chosen by worst held block, then MAE."""
    fit = np.concatenate([split_ids("train"), split_ids("dev")])
    require(len(history) == len(target) == fit[-1]+1, "test frames cannot be used for fitting")
    folds = []
    for hold in np.array_split(fit, 5):
        ids = fit[(fit < hold[0]-LOOKBACK) | (fit > hold[-1]+LOOKBACK)]
        folds.append((ids, hold))
    configs = []
    for lag, weight in [(0, 0), (1, .25), (2, .25), (3, .25), (1, 1), (2, 1), (3, 1)]:
        features = design(history, lag, weight)
        # Solve in the dual using only training rows for each fold's centering.
        for family in [(0,), (15, 60, 240, 960, 3840)]:
            results = []
            for scale in family:
                for reg in (.0001, .001, .01, .1, 1):
                    residuals = []
                    for ids, hold in folds:
                        prediction = solve(features, target, ids, scale, reg, hold)
                        residuals.extend(abs(prediction - target[hold]))
                    results.append((float(max(residuals)), float(np.mean(residuals)), scale, reg))
            maximum, mae, scale, reg = min(results)
            configs.append(dict(past=lag, weight=weight, scale=scale, reg=reg, cv_max=maximum, cv_mae=mae))
    return sorted(configs, key=lambda v: (v["cv_max"], v["cv_mae"]))


def solve(features, target, ids, scale, reg, query):
    shift = features[ids].mean(0)
    centers = features[ids] - shift
    offset = target[ids].mean()
    coeff = np.linalg.solve(kernel(centers, centers, scale)+reg*np.eye(len(ids)), target[ids]-offset)
    return offset + kernel(features[query]-shift, centers, scale) @ coeff


def propose(x, train_y):
    fit = np.concatenate([split_ids("train"), split_ids("dev")])
    test = np.concatenate([split_ids(k) for k in "ABC"])
    end = fit[-1] + 1
    configs = learners(x[:end], train_y)
    predictions = []
    for v in configs:
        a = design(x, v["past"], v["weight"])
        predictions.append(solve(a, train_y, fit, v["scale"], v["reg"], test))
    # Model agreement rule uses predictions only. No display values at inference.
    with np.load(OUT / "audit.npz", allow_pickle=False) as data:
        base = data["comparator"]
    votes = np.array(predictions)
    closest = np.clip(base, votes.min(0), votes.max(0))
    variants = {"CV-best": votes[0], "CV-median": np.median(votes, axis=0), "consensus": closest}
    (OUT / "crossfit.json").write_text(json.dumps(configs, indent=2), encoding="utf-8")
    return base, variants


def main():
    with np.load(OUT / "features.npz", allow_pickle=False) as f:
        x = f["x"]
    refs = references()[3:-3]
    base, variants = propose(x, refs[:split_ids("dev")[-1]+1])
    blocks = [split_ids(k) for k in "ABC"]
    test = np.concatenate(blocks)
    require(len(test) == 161, "coverage mismatch")
    target = refs[test]
    np.savez(OUT / "recheck.npz", **variants)
    rows = []
    for block, positions in zip(["A", "B", "C", "pooled"],
                                [np.flatnonzero(np.isin(test, b)) for b in blocks]+[np.arange(len(test))]):
        for name, attempt in variants.items():
            e = abs(attempt - target)
            diff = (e - abs(base - target))[positions]
            row = dict(block=block, model=name, **errors(attempt[positions], target[positions]),
                       improved=int((diff < -1e-9).sum()), worse=int((diff > 1e-9).sum()),
                       peak_frame=int(test[positions[np.argmax(e[positions])]] + 424))
            rows.append(row)
            if block == "pooled":
                print(row)
    with (OUT / "recheck.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


if __name__ == "__main__":
    main()
