"""Offline, single-clip feasibility study. Reads two named research files, never a camera.
Run from the project root with Python, NumPy and OpenCV headless. No app integration.
"""
import hashlib
import json
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
INPUT = ROOT / ".tools/finger11"
OUT = ROOT / ".tools/study11/wrist"
CLIP = INPUT / "v5.mp4"
REF = INPUT / "v5-angles.json"
SPLITS = dict(train=(424, 509), dev=(514, 557), A=(563, 609), B=(615, 668), C=(674, 733))
FRAMES = np.arange(424, 734)
LOOKBACK = 3


def require(ok, why):
    if not ok:
        raise ValueError(why)


def checksum(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def silhouette(roi, contrast=22):
    """Only the exterior of the hand. Drop interface strip and proximal device region."""
    require(roi.shape == (640, 596, 3), "wrong video panel")
    b, g, r = cv2.split(roi[55:474].astype(np.int16))
    skin = np.uint8((r-b > contrast) & (r-g > 7) & (r > 53))
    contours = cv2.findContours(skin, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0]
    hull = cv2.convexHull(max(contours, key=cv2.contourArea))
    mask = cv2.fillConvexPoly(np.zeros_like(skin), hull, 1)
    require(.17 < mask.mean() < .94, "unusable silhouette, abort instead of dropping a frame")
    return cv2.resize(mask.astype(np.float32), (32, 24), interpolation=cv2.INTER_AREA)


def extract(contrasts=(22,)):
    require(checksum(CLIP) == "84f36543df18ce419227d2d2dddeb8fbc28a31e8e98bd0ffafa0dc35307d9d83",
            "unexpected clip")
    cv2.setNumThreads(1)
    stream = cv2.VideoCapture(str(CLIP), cv2.CAP_FFMPEG)
    outputs, fingerprints = [], []
    try:
        require(stream.isOpened() and abs(stream.get(cv2.CAP_PROP_FPS) - 30) < 1e-6, "bad video")
        for n in range(734):
            ok, frame = stream.read()
            require(ok and frame.shape == (1080, 1920, 3), f"decode at {n}")
            if n < 424:
                continue
            roi = frame[269:909, 295:891]
            fingerprints.append(hashlib.sha256(roi.tobytes()).hexdigest())
            outputs.append([silhouette(roi, c) for c in contrasts])
    finally:
        stream.release()
    x = np.array(outputs, dtype=np.float64).reshape(len(FRAMES), len(contrasts), -1)
    return (x[:, 0] if len(contrasts) == 1 else x), np.array(fingerprints)


def references():
    require(checksum(REF) == "957a34a5230d5c925e77fe579284f0dab75ea66c0406be5f25fef4fa1230b3b6",
            "unexpected transcription")
    rows = json.loads(REF.read_text(encoding="utf-8"))
    require([r["frame"] for r in rows] == list(range(421, 737)), "reference gap")
    require([r["frame"] for r in rows if r["strict_calibrated"]] == FRAMES.tolist(), "wrong interval")
    require(all(abs(r["video_time_s"] - r["frame"]/30) < 1e-5 for r in rows), "wrong time")
    y = np.array([float(r["display_deg"]) for r in rows])
    require(np.isfinite(y).all(), "invalid reference")
    return y


def split_ids(name):
    lo, hi = SPLITS[name]
    return np.arange(lo, hi + 1) - FRAMES[0]


def design(x, past, weight):
    if past == 0:
        return x
    # Causal only. The first training image initializes missing history.
    delta = x - x[np.maximum(0, np.arange(len(x)) - past)]
    return np.column_stack([x, weight * delta])


def kernel(a, b, scale):
    d = np.maximum((a*a).sum(1)[:, None] + (b*b).sum(1) - 2*(a @ b.T), 0)
    if scale:
        return np.exp(-d/scale)
    return a @ b.T / a.shape[1]


def fit(x, y, cfg):
    past, weight, scale, penalty = cfg
    train = split_ids("train")
    centers = design(x, past, weight)[train]
    shift = centers.mean(0)
    centers -= shift
    offset = y[train].mean()
    coeff = np.linalg.solve(kernel(centers, centers, scale) + penalty*np.eye(len(train)), y[train]-offset)
    return dict(shift=shift, centers=centers, coeff=coeff, offset=offset)


def predict(x, cfg, model):
    past, weight, scale, _ = cfg
    inputs = design(x, past, weight) - model["shift"]
    return kernel(inputs, model["centers"], scale) @ model["coeff"] + model["offset"]


def errors(pred, ref):
    e = np.abs(pred - ref)
    require(np.isfinite(e).all(), "bad prediction")
    return dict(n=len(e), mae=float(e.mean()), maximum=float(e.max()), missed=int((e >= 9).sum()))


def select(x, y):
    dev = split_ids("dev")
    require(len(x) == len(y) == dev[-1]+1, "selection must not access test inputs")
    result = {}
    for name, patterns in [("shape", [(0, 0)]),
                           ("motion", [(p, w) for p in (1, 2, 3) for w in (.25, 1, 2)])]:
        candidates = []
        for past, weight in patterns:
            for scale in (0, 15, 60, 240, 960):
                for penalty in (.0001, .001, .01, .1, 1):
                    cfg = (past, weight, scale, penalty)
                    model = fit(x, y, cfg)
                    scores = errors(predict(x, cfg, model)[dev], y[dev])
                    candidates.append((scores["maximum"], scores["mae"], cfg))
        worst, mae, cfg = min(candidates)
        result[name] = dict(cfg=cfg, dev_max=worst, dev_mae=mae, attempts=len(candidates))
    chosen = min(result, key=lambda name: (result[name]["dev_max"], result[name]["dev_mae"]))
    return dict(selected=chosen, candidates=result)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    x, raw = extract()
    refs = references()
    y = refs[3:-3]
    end = split_ids("dev")[-1] + 1
    plan = select(x[:end], y[:end])
    print(json.dumps(plan))
    for name, item in plan["candidates"].items():
        np.savez(OUT / f"{name}.npz", **fit(x[:end], y[:end], item["cfg"]))
    np.savez(OUT / "features.npz", x=x, raw=raw)
    (OUT / "freeze.json").write_text(json.dumps(plan, sort_keys=True), encoding="utf-8")
    print("selection digest", checksum(OUT / "freeze.json"))


if __name__ == "__main__":
    main()
