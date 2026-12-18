"""Mask-only benchmark. No camera. The supplied wrist endpoints are fixed for
all methods. This isolates forearm direction error due to segmentation, not ROM.
Uses public HGR for noncommercial research. Citations in docs/Goniometer-12.md.
"""
import csv
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile
import cv2
import numpy as np
from wrist import ROOT, require

WORK = ROOT/".tools/study12"
COUNT = {"hgr2b": 574, "hgr2a": 85, "hgr1": 899}


def index(archive):
    return {Path(n).stem:n for n in archive.namelist() if not n.endswith("/")}


def forearm_band(points, shape):
    # The image frame is upright. Analyze transverse strips proximal to the wrist.
    center = points.mean(0)
    across = points[1]-points[0]
    if across[0] < 0:
        across = -across
    along = np.array([-across[1], across[0]])
    if np.linalg.norm(across) < 8:
        return None
    distance = np.linspace(.6, 1.4, 17)
    across_axis = np.linspace(-1.45, 1.45, 291)
    locations = center + along*distance[:,None,None] + across*across_axis[None,:,None]
    col, row = np.rint(locations).astype(int).transpose(2,0,1)
    height,width = shape
    valid = (row>=0)&(row<height)&(col>=0)&(col<width)
    return row.clip(0,height-1), col.clip(0,width-1), valid, distance, across_axis


def direction(samples, band):
    _, _, valid, distance, u = band
    active = (samples & valid).astype(np.uint8)
    closed = cv2.morphologyEx(active, cv2.MORPH_CLOSE, np.ones((1,9), np.uint8))
    # Longest contiguous chord that does not reach the ends of the sampling strip.
    spans = np.diff(np.pad(closed.astype(np.int16), ((0,0),(1,1))), axis=1)
    rows, left = np.where(spans==1)
    right = np.where(spans==-1)[1]-1
    usable = (left>0)&(right<len(u)-1)&(right-left>=40)
    if not np.any(usable):
        return np.nan
    rows, left, right = rows[usable], left[usable], right[usable]
    order = np.argsort(-(right-left),kind="stable")
    _, take = np.unique(rows[order],return_index=True)
    if len(take)<5:
        return np.nan
    ix = order[take]
    centers = (u[left[ix]]+u[right[ix]])/2
    return float(np.degrees(np.median(np.arctan2(centers, distance[rows[ix]]))))


def candidates(pixels, band):
    b,g,r = pixels.astype(np.float64).transpose(2,0,1)
    old = [direction((r-b>c)&(r-g>7)&(r>53), band) for c in [18,22,26]]
    # Color ratios reduce sensitivity to exposure. Keep luminance noise out.
    probed = [direction((r>g*k)&(r>b)&(r>20),band) for k in [1.02,1.06,1.10]]
    votes = np.array(probed)
    agree = np.isfinite(votes).all() and np.ptp(votes)<3
    # Change only large discrepancies supported by all chromaticity estimates.
    corrected = [float(np.median(votes)) if agree and (not np.isfinite(v) or
                  (min(abs(votes-v))>5)) else v for v in old]
    return old, corrected, probed


def trial(dataset):
    cv2.setNumThreads(1)
    rows = []
    with ZipFile(WORK/f"{dataset}_feature_pts.zip") as points, ZipFile(WORK/f"{dataset}_images.zip") as rgb, ZipFile(WORK/f"{dataset}_skin.zip") as labels:
        pi, ri, li = index(points), index(rgb), index(labels)
        require(len(pi)==COUNT[dataset] and pi.keys()==ri.keys()==li.keys(), "different image and label sets")
        for name in sorted(pi):
            xml = ElementTree.fromstring(points.read(pi[name]))
            pts = np.array([(float(p.get("x")),float(p.get("y"))) for p in xml.iter("FeaturePoint")
                            if p.get("category")=="Wrist"])
            image = cv2.imdecode(np.frombuffer(rgb.read(ri[name]),np.uint8), cv2.IMREAD_COLOR)
            band = forearm_band(pts, image.shape[:2]) if pts.shape==(2,2) else None
            ref = np.nan
            old = new = ratios = [np.nan]*3
            if band is not None:
                r,c = band[:2]
                old, new, ratios = candidates(image[r,c], band)
                mask = cv2.imdecode(np.frombuffer(labels.read(li[name]),np.uint8), cv2.IMREAD_GRAYSCALE)
                require(mask.shape == image.shape[:2], "misaligned mask")
                ref = direction(mask[r,c]<128, band)
            rows.append([name,name.split("_")[-2],ref,*old,*new,*ratios])
    with (WORK/f"{dataset}_angles.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["file","id","mask", "old18","old22","old26","new18","new22","new26","low","mid","high"])
        writer.writerows(rows)
    print(dataset, len(rows), len(set(r[1] for r in rows)), "subjects")
    arr = np.array([row[2:] for row in rows])
    ref = arr[:,0]
    print("reference", np.isfinite(ref).sum())
    for j in range(1,4):
        old, new = abs(arr[:,j]-ref), abs(arr[:,j+3]-ref)
        print("paired", np.isfinite(old+new).sum(),"regressed", (new>old+1e-9).sum(),
              "improved", (new<old-1e-9).sum())
        print("n max mean >=9",[(np.isfinite(e).sum().item(), round(float(np.nanmax(e)),2),
              round(float(np.nanmean(e)),3), int((e>=9).sum())) for e in (old,new)])


if __name__ == "__main__":
    import sys
    trial(sys.argv[1])
