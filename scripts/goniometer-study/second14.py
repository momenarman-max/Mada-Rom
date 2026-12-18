"""Additional fixed test on the other camera of the same 127 participants.
Estimates are compared against the reference for that view, not the other camera.
"""
import csv
import json
import cv2
import numpy as np
from test14 import score, fresh, OUT, FILES, NEW
from wrist import ROOT, require, checksum

SECOND = FILES / "second"
SOURCE = {
    "other3":(3,63,"7f38e4825ec75ce60c812e30abeeb6bc118f0b04d2ebf234879ae046cb85eae8"),
    "other6":(1,64,"a90fcd177908a0d01b98acd8a134b8d4b85830def9281685a26876402c2a61fe"),
}


def main():
    cv2.setNumThreads(1)
    roster = SECOND/"roster.json"
    require(checksum(roster) == "790a81da7eead93cb36a105a6b4879243bdcfaf9d90f89fd7088eea8e470884f", "second view changed")
    first = [r for name in ("roster.json", "final-roster.json") for r in json.loads((FILES/name).read_bytes())]
    other = json.loads(roster.read_bytes())
    require(len(first) == len(other) == 127, "missing frames")
    for f, s in zip(first, other):
        require(f["subject"] == s["subject"] and f["frame"] == s["frame"] and
                f["camera"] != s["camera"], "second view mismatch")
    results = []
    paired = {}
    for group in (*NEW, *SOURCE):
        if group in SOURCE:
            data = fresh(group, SOURCE[group], folder=SECOND, archive="locked"+group[-1])
            results.append(score(group, "unseen_second_view", *data))
        with np.load(OUT/f"{group}-scores.npz", allow_pickle=False) as f:
            before, after = (abs(f[tag] - f["truth"][:,None]) for tag in ("old", "new"))
            require(np.array_equal(np.isfinite(before), np.isfinite(after)), "missing comparison")
            for sid, a, b in zip(f["people"], before, after):
                rows = paired.setdefault(sid, {})
                require(group[-1] not in rows, "repeated view")
                rows[group[-1]] = (a,b)
    require(len(paired)==127 and all(set(x)=={"3","6"} for x in paired.values()), "missing paired participant")
    with (ROOT/"docs/Second-14.csv").open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f,fieldnames=list(results[0]))
        writer.writeheader()
        writer.writerows(results)
    all_errors = np.stack([[v[k] for k in ("3","6")] for v in paired.values()])
    a, b = all_errors[:,:,0,:], all_errors[:,:,1,:]
    covered = np.isfinite(a).any(2)
    print("paired photos in both views",int(covered.all(1).sum()),"at least one",int(covered.any(1).sum()))
    print("both views combined")
    for v in [a,b]:
        print(int(np.isfinite(v).sum()), np.nanmax(v), np.nanmean(v), int((v>=9).sum()),
              "photos",int((v>=9).any(2).sum()),"people",int((v>=9).any((1,2)).sum()))
    print("strictly higher errors",int((b>a).sum()))


if __name__ == "__main__":
    main()
