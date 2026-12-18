"""Verify study invariants and export only aggregate metrics, never samples or models."""
import csv
import json
import numpy as np

from wrist import ROOT, FRAMES, OUT, checksum, design, errors, references, require, silhouette, split_ids
from robustness import ABC, FIT, GAPS, OTHER


def readcsv(name):
    with (OUT / name).open("r", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def main():
    require(errors(np.array([9., -9., 8.99]), np.zeros(3))["missed"] == 2, "threshold is strict")
    require(np.array_equal(np.sort(np.r_[FIT, ABC, GAPS]), np.arange(len(FRAMES))), "missing/reused frame")
    roi = np.full((640, 596, 3), 251, dtype=np.uint8)
    roi[90:466, 122:453] = (60, 105, 145)
    a = silhouette(roi)
    roi[180:345, 180:350] = 0
    roi[:55] = (56, 98, 115)
    require(np.array_equal(a, silhouette(roi)), "interior device or interface affected synthetic silhouette")
    x = np.arange(120.).reshape(40, 3)
    for lag in range(4):
        require(np.array_equal(design(x, lag, 1.)[:16], design(x[:16], lag, 1.)), "noncausal features")
    rows = []
    for name, phase in [("scores", "first"), ("recheck", "reused"), ("guarded", "reused"),
                        ("sensitivity", "posthoc"), ("robustness", "stress")]:
        for r in readcsv(name+".csv"):
            if name == "scores" and r["block"] == "dev":
                continue
            if name == "sensitivity":
                r.update(block="ABC", model="guarded-grid")
            elif name == "robustness":
                r["model"] = "augmented" if r["block"] == "augmented" else "retrospective"
            rows.append(dict(phase=phase, **r))
    require(len([r for r in rows if r["phase"] == "posthoc"]) == 75, "incomplete grid")
    for row in rows:
        require(int(row["improved"]) + int(row["worse"]) <= int(row["n"]), "invalid count")
        require((float(row["maximum"]) < 9) == (int(row["missed"]) == 0), "inconsistent tail")
    with np.load(OUT / "hypothesis.npz", allow_pickle=False) as a:
        require(np.array_equal(a["frame"], FRAMES[OTHER]), "missing or reordered proxy predictions")
        truth = references()[3:-3][OTHER]
        require(np.array_equal(truth, a["signed_display"]), "misaligned reference")
        e = errors(a["pred"], truth)
        before = errors(a["base"], truth)
        delta = np.abs(a["pred"]-truth)-np.abs(a["base"]-truth)
        row = next(r for r in rows if r["block"] == "remaining" and r["contrast"] == "22")
        require(abs(e["maximum"]-float(row["maximum"])) < 1e-9 and
                abs(e["mae"]-float(row["mae"])) < 1e-9 and
                int((delta > 0).sum()) == int(row["worse"]) and
                int((delta < 0).sum()) == int(row["improved"]), "paired regression mismatch")
        print("180 paired, initial and retrospective", before, e)
    lock = (ROOT / ".tools/angle9/release.lock").read_text(encoding="utf-8-sig").splitlines()
    hashes = [checksum(ROOT / "lib" / f"{f}.ts").upper() for f in ["geometry", "landmarkers", "tracking"]]
    require(lock == hashes, "deployed engine lock changed")
    coverage = json.loads((ROOT / ".tools/rotation11/isolated-stats5.json").read_text(encoding="utf-8-sig"))
    require(coverage["frames"] == 310 and coverage["isolated"] and
            all(coverage[side][field] == [] for side in ("right", "left") for field in ("valid15","valid16")),
            "unexpected wrist control")
    shoulder = json.loads((ROOT / ".tools/body11/summary.json").read_text(encoding="utf-8-sig"))
    for mode in ("full", "heavy"):
        s = shoulder[mode]["frames"]
        require(s["attempted"] == 51 and s["available"] == 20 and s["unavailable"] == 31,
                "shoulder coverage mismatch")
    fields = ["phase", "model", "block", "n", "mae", "maximum", "missed", "improved", "worse",
              "peak_frame", "contrast", "lag", "base_max", "history", "activity_quantile",
              "novelty_quantile", "speed_min", "distance_max"]
    with (ROOT / "docs/Goniometer-11.csv").open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)
    print("Checks passed:", len(rows), "aggregate rows. Matched clinical pairs: 0.")


if __name__ == "__main__":
    main()
