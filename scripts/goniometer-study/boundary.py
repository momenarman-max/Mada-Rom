"""Retrospective sensitivity analysis of V11. No physical input or clinical deployment."""
import csv
import cv2
import numpy as np
from robustness import FIT, OTHER, fit_committee, infer
from wrist import ROOT, OUT, FRAMES, CLIP, checksum, extract, references, predict, require

DEST = ROOT/".tools/study12"
CONTRASTS = np.arange(14,31)
ANCHORS = np.array([4,8,12])  # V11 settings 18/22/26


def lag_delta(signal, lag=5):
    return signal - signal[np.maximum(np.arange(len(signal))-lag,0)]


def summarize(x, scores, ids):
    old = scores[:,1]
    target = np.median(old[ids], axis=0)
    direction = lag_delta(np.median(scores[ids,0], axis=0))
    displacement = np.linalg.norm(lag_delta(np.median(x[ids], axis=0)), axis=1)
    distances = np.linalg.norm(x-x[ids[1]], axis=-1)
    span = np.abs(old-target)
    return target, direction, displacement, distances, span


def calibrate(x, scores):
    _, direction, displacement, distances, span = summarize(x, scores, ANCHORS)
    # Restrict all observations and their complete 5-frame history to fit blocks.
    fit_history = FIT[np.isin(FIT-5,FIT)]
    return (np.quantile(displacement[fit_history], .90),
            np.quantile(np.abs(direction[fit_history]), .75),
            distances[ANCHORS][:,FIT].max(), span[ANCHORS][:,FIT].max())


def correct(x, scores, votes, calibration, ids=ANCHORS):
    """All predictions and past measurements only. No time IDs or references."""
    movement, substantial, size_cap, angle_cap = calibration
    old = scores[:,1]
    center, signed, travel, distance, span = summarize(x, scores, ids)
    support = np.mean((votes[ids]-center)*np.sign(signed)>0, axis=(0,1))
    forward = np.sign(center-old)*signed
    motion = (travel>movement) & (support>=.75) & (forward>0)
    outlier = (distance>size_cap) & (span>angle_cap)
    severe = outlier & ((span>3*angle_cap) | (forward>substantial))
    return np.where(motion|severe, center, old)


def features():
    x, _ = extract(CONTRASTS)
    x = x.transpose(1,0,2)
    with np.load(OUT/"features.npz",allow_pickle=False) as f:
        require(np.array_equal(x[8],f["x"]), "original silhouettes have changed")
    history = x[8]
    fit_ref = references()[3:-3][FIT]
    models = fit_committee(history, fit_ref)
    with np.load(OUT/"guarded.npz",allow_pickle=False) as f:
        margin = float(f["margin"])
    scores = np.array([infer(view,history,models,margin) for view in x])
    votes = np.array([[predict(view,cfg,w) for cfg,w in models] for view in x])
    with np.load(OUT/"hypothesis.npz", allow_pickle=False) as f:
        require(np.allclose(f["pred"],scores[8,1,OTHER],rtol=0,atol=1e-9), "V11 drift")
    return x,scores,votes


def background_signal():
    # Fixed light patch of the research clip only. This is not a skin reference
    # and its location cannot be assumed for ordinary patient photographs.
    require(checksum(CLIP)=="84f36543df18ce419227d2d2dddeb8fbc28a31e8e98bd0ffafa0dc35307d9d83",
            "wrong video")
    samples = []
    cap = cv2.VideoCapture(str(CLIP),cv2.CAP_FFMPEG)
    try:
        for i in range(int(FRAMES[-1])+1):
            ok,image = cap.read()
            require(ok, "error reading background")
            if i>=FRAMES[0]:
                patch = image[324:358,846:891].astype(np.int16)
                samples.append(np.median(patch[:,:,2]-patch[:,:,0]))
    finally:
        cap.release()
    return np.array(samples)


def reanchor(scene, training_level):
    # Use the opening half second, before all evaluated frames. No instrument data.
    require(len(scene)>=15 and np.isfinite(scene[:15]).all(),"no calibration")
    return int(np.rint(np.mean(scene[:15])-training_level))


def compare(scope, label, old, new, truth):
    before = np.abs(old-truth)
    after = np.abs(new-truth)
    require(np.isfinite(before+after).all(), "missing output")
    return dict(scope=scope, setting=label, comparisons=after.size,
                previous_maximum=before.max(), maximum=after.max(), previous_mae=before.mean(), mae=after.mean(),
                previous_ge9=int((before>=9).sum()), ge9=int((after>=9).sum()),
                better=int((after<before-1e-9).sum()), worse=int((after>before+1e-9).sum()))


def evaluate(x,scores,votes):
    fit = calibrate(x,scores)
    old = scores[:,1]
    new = correct(x,scores,votes,fit)
    for i in OTHER:
        # Prove that the decision needs only the current and five earlier outputs.
        window = slice(i-5,i+1)
        live = correct(x[:,window],scores[:,:,window],votes[:,:,window],fit)
        require(np.array_equal(live[:,-1],new[:,i]), "future leakage")
    truth = references()[3:-3]
    rows = []
    for i,k in enumerate(CONTRASTS):
        rows.append(compare("fixed",int(k),old[i,OTHER],new[i,OTHER],truth[OTHER]))
    for label,ids in [("v11",ANCHORS), ("all",np.arange(len(x)))]:
        rows.append(compare("pooled",label,old[ids][:,OTHER],new[ids][:,OTHER],truth[OTHER]))
    rows.append(compare("fit","all",old[:,FIT],new[:,FIT],truth[FIT]))
    neutral = background_signal()
    training_level = neutral[FIT].mean()
    for offset in (-4,-3,-2,-1,1,2,3,4):
        ids = ANCHORS+offset
        simulated = correct(x,scores,votes,fit,ids)
        rows.append(compare("all_anchors_shifted",offset,old[ids][:,OTHER],simulated[ids][:,OTHER],truth[OTHER]))
        # Adding a uniform blue-channel bias is algebraically equivalent to
        # increasing the red-minus-blue threshold by that amount. No clipping
        # or arbitrary selection of reference labels. Retain the actual raw
        # V11 estimate as comparator even when the anchors are recalibrated.
        correction = reanchor(neutral-offset,training_level)
        adjusted = ids+correction
        require(adjusted.min()>=0 and adjusted.max()<len(x),"calibration outside extracted sweep")
        calibrated = correct(x,scores,votes,fit,adjusted)
        rows.append(compare("blue_bias_after_calibration",offset,old[ids][:,OTHER],
                            calibrated[ids][:,OTHER],truth[OTHER]))
    for offset in (-1,1):
        common = OTHER[OTHER<len(truth)-1]
        rows.append(compare("display_shift",offset,old[ANCHORS][:,common],
                            new[ANCHORS][:,common],truth[common+offset]))
    DEST.mkdir(parents=True,exist_ok=True)
    np.savez(DEST/"paired.npz", predictions=new, v11=old, frame=FRAMES, rules=fit)
    with (ROOT/"docs/Boundary-12.csv").open("w",encoding="utf-8-sig",newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    print("fit envelope",fit)
    for row in rows:
        if row["scope"]!="fixed":
            print(row["scope"],row["setting"],row["comparisons"],round(row["maximum"],5),row["better"],row["worse"])


if __name__ == "__main__":
    evaluate(*features())
