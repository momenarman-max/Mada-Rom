"""Guided 2D forearm edge diagnostic only. Never reads a dial reference.
A human with access to the original full photos supplied two broad forearm
cross-sections, an approximate wrist row and a middle fingertip. The study
hardware is visible, so human input cannot be considered blinded to the pose.
"""
import csv
import math
import cv2
import numpy as np
from wrist import ROOT, checksum, require

SOURCE = ROOT / ".tools/people12"
DEST = ROOT / ".tools/study12"
PHOTOS = {
    "cureus": ("cureus4-0.jpg", "97bf0bd4a9ba3ebe3cb96fac019dbcbc2a787195b53ce59ee71118d49f1ecd3a"),
    "peerj": ("peerj10-0.png", "f1ab595b5c848de26a88c102b1a4dea78a75c4ef3c5bb2ce7e2eb61a69f232f1")
}
# Coordinates in the original, unscaled study figures. No instrument angles here.
# Two rows with rough outside edges, wrist level, middle fingertip.
SEEDS = {
    "cureus-C": ((315, 771, 831), (439, 778, 862), 249, (868, 58)),
    "cureus-D": ((855, 142, 221), (962, 143, 234), 775, (116, 506)),
    "peerj-D": ((1057, 202, 292), (1125, 192, 288), 1011, (283, 791)),
    "peerj-E": ((1057, 775, 860), (1125, 765, 855), 1009, (763, 782)),
    "peerj-F": ((1082, 1291, 1383), (1156, 1270, 1365), 1039, (1550, 895)),
}


def edges(img, seed, radius):
    y, left, right = seed
    points = []
    for row in range(y-7, y+8):
        pair = []
        for x in [left, right]:
            patch = img[row-1:row+2, x-radius-2:x+radius+3].mean(0)
            gradient = np.linalg.norm(patch[4:]-patch[:-4], axis=1)
            pair.append(float(np.argmax(gradient)+x-radius))
        points.append([row, np.mean(pair)])
    return np.array(points)


def estimate(img, seeds, radius):
    top, bottom, level, tip = seeds
    a, b = edges(img, top, radius), edges(img, bottom, radius)
    slopes = (b[:, None, 1]-a[None, :, 1])/(b[:, None, 0]-a[None, :, 0])
    slope = float(np.median(slopes))
    samples = np.vstack([a,b])
    x = np.median(samples[:,1] + slope*(level-samples[:,0]))
    return math.degrees(math.atan2(tip[0]-x, level-tip[1]) - math.atan2(-slope, 1))


def main():
    rows = []
    for panel, inputs in SEEDS.items():
        name, sha = PHOTOS[panel.split("-")[0]]
        require(checksum(SOURCE/name) == sha.lower(), "unexpected photo")
        img = cv2.imdecode(np.frombuffer((SOURCE/name).read_bytes(), np.uint8), cv2.IMREAD_COLOR)
        # Nominal search window plus narrower and wider edge searches.
        values = [estimate(img, inputs, r) for r in [6, 10, 14]]
        rows.append([panel, *values, np.median(values)])
    DEST.mkdir(parents=True, exist_ok=True)
    path = DEST/"panel_predictions.csv"
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["panel", "narrow", "nominal", "wide", "median"])
        writer.writerows(rows)
    print("Guided proxy predictions", len(rows), checksum(path))


if __name__ == "__main__":
    main()
