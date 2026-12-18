"""Post-hoc feasibility only. Fit the correction rule on earlier blocks.
The hypotheses were informed by inspecting A/B/C failures, so no independent claim.
"""
import csv
import json
import numpy as np

from recheck import solve
from wrist import FRAMES, LOOKBACK, OUT, design, errors, references, require, split_ids


def apply_gate(base, proposal, velocity, cutoff, margin):
    return np.where((velocity >= cutoff) & (abs(proposal-base) > margin), proposal, base)


def learn_gate(x, y, configs, original):
    fit = np.concatenate([split_ids("train"), split_ids("dev")])
    require(len(x) == len(y) == fit[-1]+1, "only earlier frames allowed")
    base = np.zeros(len(x))
    update = np.zeros(len(x))
    for hold in np.array_split(fit, 5):
        ids = fit[(fit < hold[0]-LOOKBACK) | (fit > hold[-1]+LOOKBACK)]
        base[hold] = solve(x, y, ids, *original[2:], hold)
        estimates = np.array([solve(design(x, c["past"], c["weight"]), y, ids,
                                    c["scale"], c["reg"], hold) for c in configs])
        update[hold] = np.clip(base[hold], estimates.min(0), estimates.max(0))
    velocity = speed(x)
    options = []
    change = abs(update[fit]-base[fit])
    nz = change[change > 1e-9]
    for cutoff in np.quantile(velocity[fit], np.arange(0, 1, .05)):
        for margin in np.r_[0., np.quantile(nz, np.arange(0, 1.01, .05))]:
            pred = apply_gate(base, update, velocity, cutoff, margin)
            new = abs((pred-y)[fit])
            diff = new - abs((base-y)[fit])
            if not (diff > 1e-9).any():
                options.append((float(new.max()), float(new.mean()), float(cutoff), float(margin)))
    return min(options)


def speed(x):
    return np.linalg.norm(np.diff(x, axis=0, prepend=x[:1]), axis=1)


def main():
    with np.load(OUT / "features.npz", allow_pickle=False) as f:
        x = f["x"]
    config = json.loads((OUT / "crossfit.json").read_text(encoding="utf-8"))
    shape = json.loads((OUT / "freeze.json").read_text(encoding="utf-8"))["candidates"]["shape"]["cfg"]
    y = references()[3:-3]
    end = split_ids("dev")[-1]+1
    _, _, cutoff, margin = learn_gate(x[:end], y[:end], config, shape)
    print("movement cutoff, correction margin", cutoff, margin)
    test = np.concatenate([split_ids(k) for k in "ABC"])
    with np.load(OUT / "audit.npz", allow_pickle=False) as audit, np.load(OUT / "recheck.npz", allow_pickle=False) as trial:
        base, proposal = audit["comparator"], trial["consensus"]
        require(np.array_equal(FRAMES[test], audit["frame"]), "wrong audit rows")
    guarded = apply_gate(base, proposal, speed(x)[test], cutoff, margin)
    np.savez(OUT / "guarded.npz", prediction=guarded, cutoff=cutoff, margin=margin)
    rows = []
    for block in ["A", "B", "C", "pooled"]:
        ids = np.isin(test, test if block == "pooled" else split_ids(block))
        ref = y[test[ids]]
        e = abs(guarded[ids]-ref)
        delta = e - abs(base[ids]-ref)
        row = dict(block=block, model="guarded", **errors(guarded[ids], ref),
                   improved=int((delta < -1e-9).sum()), worse=int((delta > 1e-9).sum()),
                   peak_frame=int(FRAMES[test[ids]][np.argmax(e)]))
        print(row)
        rows.append(row)
    with (OUT / "guarded.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


if __name__ == "__main__":
    main()
