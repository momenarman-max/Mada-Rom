"""Test both preselected models once on all later blocks. No selective exclusion."""
import csv
import hashlib
import json
import numpy as np

from wrist import FRAMES, LOOKBACK, OUT, SPLITS, checksum, errors, fit, predict, references, require, split_ids


def main():
    planfile = OUT / "freeze.json"
    require(checksum(planfile) == "37d2894dd7975c87e7b8393d75f6a55adf5149e4a4cb233d60c67420578d644f",
            "review frozen selection before evaluating")
    plan = json.loads(planfile.read_text(encoding="utf-8"))
    with np.load(OUT / "features.npz", allow_pickle=False) as f:
        x, raw = f["x"], f["raw"]
    ref = references()
    y = ref[3:-3]
    groups = {k: split_ids(k) for k in SPLITS}
    seen = np.concatenate([groups["train"], groups["dev"]])
    test = np.concatenate([groups[name] for name in "ABC"])
    require(len(test) == 161 and len(set(test) & set(seen)) == 0, "split mismatch")
    require(all(a[1] + LOOKBACK < b[0] for a, b in zip(list(SPLITS.values()), list(SPLITS.values())[1:])),
            "history crosses split")
    require(len(x) == len(raw) == len(y) == 310, "wrong coverage")
    shape_hash = np.array([hashlib.sha256(row.tobytes()).hexdigest() for row in x])
    for name, digests in [("raw ROI", raw), ("silhouette", shape_hash)]:
        print(name, "test matches train/dev", int(np.isin(digests[test], digests[seen]).sum()),
              "unique test", len(np.unique(digests[test])))
    preds = {}
    for name, candidate in plan["candidates"].items():
        cfg = candidate["cfg"]
        with np.load(OUT / (name+".npz"), allow_pickle=False) as model:
            pred = predict(x, cfg, model)
            end = groups["train"][-1]+1
            rebuilt = fit(x[:end], y[:end], cfg)
            require(np.allclose(pred, predict(x, cfg, rebuilt), atol=1e-10, rtol=0), "weights drifted")
            for i in test:
                # Calling the same model with no future data must give the same answer.
                block = x[i-LOOKBACK:i+1]
                require(abs(predict(block, cfg, model)[-1] - pred[i]) < 1e-9, "future leakage")
        preds[name] = pred
    rows = []
    for name, block in [("dev", groups["dev"]), *[(k, groups[k]) for k in "ABC"], ("pooled", test)]:
        base = np.abs(preds["shape"][block] - y[block])
        for key, p in preds.items():
            metric = errors(p[block], y[block])
            diff = np.abs(p[block] - y[block]) - base
            row = dict(block=name, model=key, **metric, improved=int((diff < -1e-9).sum()),
                       worse=int((diff > 1e-9).sum()), peak_frame=int(FRAMES[block[np.argmax(base+diff)]]))
            rows.append(row)
            print(name, key, metric["n"], round(metric["mae"], 3), round(metric["maximum"], 3),
                  metric["missed"], row["improved"], row["worse"], row["peak_frame"])
    with (OUT / "scores.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    primary = preds[plan["selected"]][test]
    # Compare all models with the same-frame reference above. Perturb time only
    # as a separate diagnostic. The last three displayed values are transitional.
    for delta in (-3, -1, 0, 1, 3):
        common = test[test < len(y) - 3]
        values = errors(preds[plan["selected"]][common], ref[3 + common + delta])
        print("sensitivity", delta, values["n"], round(values["maximum"], 3))
    np.savez(OUT / "audit.npz", frame=FRAMES[test], display=y[test], prediction=primary,
             comparator=preds["shape"][test])
    print("Clinical release blocked: no verified clock synchronization, complete pose, or independent subjects.")


if __name__ == "__main__":
    main()
