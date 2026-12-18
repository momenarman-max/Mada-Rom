"""Verify every paired error, including flagged frames, and publish coverage."""
import csv
import numpy as np
from test14 import FILES, NEW, PREV, OUT, DATASETS, ORIGINAL
from hand_edges import direction
from verify13 import read
from second14 import SOURCE, SECOND
from wrist import ROOT, checksum, require


def matching(actual, expected):
    require(np.array_equal(actual, expected, equal_nan=True), "changed numbers or order")


def verify():
    rows = read(ROOT / "docs/Background-14.csv") + read(ROOT / "docs/Second-14.csv")
    require([r["group"] for r in rows] == list(DATASETS + ORIGINAL + tuple(NEW) + tuple(SOURCE)), "lost group")
    persons = {"PALM_0041"}
    views = {v:set() for v in ("3","6")}
    summary = []
    for row in rows:
        k = row["group"]
        hgr = k in DATASETS
        fresh = k in NEW or k in SOURCE
        with np.load(OUT / f"{k}-scores.npz", allow_pickle=False) as data:
            people, target, old, new, flag = [data[v] for v in ("people", "truth", "old", "new", "ambiguous")]
        if not hgr and k not in SOURCE:
            require(len(set(people)) == len(people) and not persons.intersection(people), "reused subject")
            persons.update(people)
        if fresh:
            require(len(people) == len(set(people)) and not views[k[-1]].intersection(people), "duplicate view")
            views[k[-1]].update(people)
            with np.load(OUT / f"{k}-predictions.npz", allow_pickle=False) as raw:
                matching(old, raw["previous"])
                matching(new, raw["updated"])
                require(np.array_equal(people, raw["people"]), "changed held-out participants")
            path = FILES / f"{k}.npz" if k in NEW else SECOND / f"locked{k[-1]}.npz"
            require(checksum(path) == (NEW | SOURCE)[k][2], "changed archive")
            with np.load(path, allow_pickle=False) as archive:
                require(np.array_equal(people, archive["subjects"]), "changed archive order")
                refs = [direction(label, (None, None, valid, np.linspace(.6, 1.4, 17),
                                          np.linspace(-1.45, 1.45, 291)))
                        for label, valid in zip(archive["mask"], archive["valid"])]
                matching(target, np.asarray(refs))
        else:
            with np.load(PREV / (k + ("-results.npz" if hgr else "-guard.npz")), allow_pickle=False) as ref:
                require(np.array_equal(people, ref["subjects"]), "changed participants")
                matching(target, ref["truth"])
                matching(old, ref["proposal" if hgr else "new"])
                if k == "hgr1":
                    peak = list(ref["names"]).index("W_P_hgr1_id06_2")
                    require(flag[peak] and np.isfinite(new[peak]).all(), "ambiguity flag or measurements lost")
                if k == "blind3":
                    peak = list(people).index("PALM_0260")
                    require(np.all(abs(new[peak] - target[peak]) < 9), "unresolved studio example")
        require(old.shape == new.shape == (len(target), 3), "different attempts")
        require(np.array_equal(np.isfinite(old), np.isfinite(new)), "coverage changed")
        a = abs(old - target[:, None])
        b = abs(new - target[:, None])
        valid = np.isfinite(a)
        require(np.all(b[valid] <= a[valid]), f"{k} has at least one worse estimate")
        counts = dict(images=len(target), people=len(set(people)), usable_references=np.isfinite(target).sum(),
                      common_images=valid.any(1).sum(), comparisons=valid.sum(), improved=(b < a).sum(),
                      worse=(b > a).sum(), before_ge9=(a >= 9).sum(), after_ge9=(b >= 9).sum())
        if hgr:
            counts["flagged_images"] = flag.sum()
        for name, expected in counts.items():
            require(int(row[name]) == expected, k + " wrong " + name)
        for label, arr in [("before", a), ("after", b)]:
            for stat, expected in [("max", arr[valid].max()), ("mae", arr[valid].mean())]:
                require(float(row[label + "_" + stat]) == expected, "wrong " + stat)
        for i in range(len(target)):
            summary.append(dict(group=k, image=i+1, reference_available=int(np.isfinite(target[i])),
                                available_pairs=valid[i].sum(), improved=(b[i] < a[i]).sum(),
                                worse=(b[i] > a[i]).sum(), changed_without_reference=(
                                    ~valid[i] & (abs(old[i]-new[i]) > 0)).sum(),
                                before_max=np.max(a[i,valid[i]]) if valid[i].any() else "",
                                after_max=np.max(b[i,valid[i]]) if valid[i].any() else "",
                                flagged=int(flag[i]) if hgr else ""))
    require(views["3"] == views["6"] and len(views["3"]) == 127, "lost paired view")
    require(len(persons) == 258 and len(summary) == 1942, "wrong participant or image count")
    lock = (ROOT / ".tools/angle9/release.lock").read_text(encoding="utf-8-sig").splitlines()
    require(lock == [checksum(ROOT / "lib" / f"{n}.ts").upper() for n in ("geometry", "landmarkers", "tracking")],
            "release changed")
    with (ROOT / "docs/Images-14.csv").open("w", encoding="utf-8-sig", newline="") as out:
        writer = csv.DictWriter(out, fieldnames=list(summary[0]))
        writer.writeheader()
        writer.writerows(summary)
    above = sum(r["after_max"] != "" and r["after_max"] >= 9 for r in summary)
    print(len(summary), "images,", sum(r["available_pairs"] for r in summary), "paired, no increases.")
    print(above, "images with errors >= 9 degrees. No clinical clearance.")


if __name__ == "__main__":
    verify()
