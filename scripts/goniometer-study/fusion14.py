"""Additional research candidate for clutter. Do not use in production.
Combine semantic segmentation and RGB texture. Fit on HGR1 with subject folds.
Compare separate strategies to the fixed candidate without changing it.
"""
import csv
import sys
import cv2
import numpy as np
from body_skin14 import read_hgr, contextual, geometric_angles, OUT, DATASETS, ROOT
from context_train import train, infer, load_model
from wrist import require

SEG = ROOT / ".tools/seg14"


def load(k):
    x, valid, labels, subjects = read_hgr(k)
    scores = np.fromfile(SEG / f"{k}-scores.bin", dtype=np.uint8).reshape(valid.shape) / np.float32(255.)
    return x, valid, labels, subjects, scores


def features(x, p):
    cues = [p, np.sqrt(p), np.square(p), x[:, :, 17], x[:, :, 18]]
    for width in [9, 41]:
        local = cv2.blur(p, (width, 3))
        cues.extend([local, p-local, cv2.blur(p*x[:, :, 13], (width, 3))])
    return np.dstack([contextual(x), *cues])


def fit():
    rng = np.random.default_rng(1455)
    x, valid, labels, subjects, sem = load("hgr1")
    data, wanted, who = [], [], []
    for i, g in enumerate(subjects):
        available = np.flatnonzero(valid[i])
        idx = rng.choice(available, min(len(available), 180), replace=False)
        data.append(features(x[i], sem[i]).reshape(-1, 41)[idx])
        wanted.append(labels[i].ravel()[idx])
        who.extend([g]*len(idx))
    a, b, people = np.vstack(data), np.concatenate(wanted).astype(np.float32), np.array(who)
    for fold in range(4):
        use = people % 4 != fold
        require(not np.isin(subjects[subjects % 4 == fold], people[use]).any(), "subject overlap")
        model = train(a[use], b[use], 1455+fold)
        np.savez(OUT/f"fusion{fold}.npz", mean=model[0], scale=model[1],
                 **{f"p{i}": w for i, w in enumerate(model[2])})
        print(fold, int(use.sum()), flush=True)


def proposals(v, prior, context, shade):
    center = np.median(v, axis=1, keepdims=True)
    yield "direct", np.where(np.isfinite(center) & np.isfinite(prior), center, prior)
    for name, votes in [("core", v[:, 1:4]), ("all", v),
                        ("consensus", np.column_stack([v[:,1:4],context[:,1:4],shade[:,1:4]]))]:
        delta = np.median(votes, axis=1, keepdims=True)-prior
        apply = (np.ptp(votes, axis=1, keepdims=True) <= 3) & (abs(delta) > 9)
        yield name, np.where(apply, prior + .85*delta, prior)


def compare(k):
    x, valid, _, subjects, sem = load(k)
    models = [load_model(OUT/f"fusion{i}.npz") for i in range(4)]
    # Always use the matching holdout fold, even for a previously seen numeric group.
    prob = np.stack([infer(features(x[i], sem[i]), models[int(g) % 4])
                     for i, g in enumerate(subjects)])
    votes = geometric_angles(prob, valid)
    np.save(OUT/f"{k}-fusion-angles.npy", votes, allow_pickle=False)
    ctx, shade = [np.load(OUT/f"{k}-{m}-angles.npy", allow_pickle=False) for m in ("context","shade")]
    with np.load(OUT/f"{k}-scores.npz", allow_pickle=False) as f:
        prior, truth = f["new"], f["truth"][:,None]
    initial = abs(prior-truth)
    for method, output in proposals(votes, prior, ctx, shade):
        err = abs(output-truth)
        require(np.array_equal(np.isfinite(output), np.isfinite(prior)), "changed coverage")
        yield dict(group=k, variant=method, max=float(np.nanmax(err)), mae=float(np.nanmean(err)),
                   ge9=int((err>=9).sum()), better=int((err<initial).sum()), worse=int((err>initial).sum()))


if __name__ == "__main__":
    cv2.setNumThreads(1)
    if "--fit" in sys.argv:
        fit()
    groups = [k for k in DATASETS if k in sys.argv] or DATASETS
    results = [r for group in groups for r in compare(group)]
    with (OUT/"fusion.csv").open("w", encoding="utf-8", newline="") as out:
        writer = csv.DictWriter(out, fieldnames=list(results[0]))
        writer.writeheader()
        writer.writerows(results)
    for r in results:
        print(*r.values())
