"""Goniometry experiment 13. Offline sampling and subject-separated segmentation.
Uses HGR under its research terms. No source is opened as a camera.
"""
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile
import cv2
import numpy as np

from hand_edges import WORK, COUNT, index, forearm_band
from wrist import ROOT, require

DEST = ROOT / ".tools/study13"
DATASETS = ("hgr1", "hgr2a", "hgr2b")
SHAPE = (17,291)


def inputs(image, points, band):
    """Use a small sample of the central wrist as an in-image skin cue.
    All inputs are computed from the RGB image and the same two anchors as v12.
    """
    rows,cols,valid,dist,u = band
    center = points.mean(0)
    width = np.linalg.norm(points[1]-points[0])
    radius = max(1,round(.14*width))
    x,y = np.rint(center).astype(int)
    wrist = image[max(y-radius,0):y+radius+1,max(x-radius,0):x+radius+1]
    require(wrist.size>0, "wrist outside image")
    color = np.median(wrist.reshape(-1,3),axis=0).astype(np.float32)
    bgr = image[rows,cols].astype(np.float32)
    b,g,r = bgr.transpose(2,0,1)
    avg = bgr.mean(2)
    delta = bgr-color
    chroma = (bgr+2)/(avg[:,:,None]+2)
    err = np.linalg.norm(chroma-(color+2)/(color.mean()+2),axis=2)
    gradient = cv2.Sobel(avg,cv2.CV_32F,1,0,ksize=3)
    features = [
        b,g,r,r-g,r-b,g-b,chroma[:,:,0],chroma[:,:,2],avg/(color.mean()+1),
        *delta.transpose(2,0,1),np.linalg.norm(delta,axis=2),err,
        r-g-(color[2]-color[1]),r-b-(color[2]-color[0]),
        np.abs(gradient),np.broadcast_to(abs(u),avg.shape),np.broadcast_to(dist[:,None],avg.shape),
    ]
    for size in [9,35]:
        mean = cv2.blur(avg,(size,3))
        features.extend([avg-mean,cv2.blur(err,(size,3)),cv2.blur(np.abs(gradient),(size,3))])
    return np.stack(features,axis=2).astype(np.float32)


def build(group):
    DEST.mkdir(parents=True,exist_ok=True)
    cv2.setNumThreads(1)
    path = DEST/f"{group}-inputs.npy"
    with np.load(WORK/f"{group}_bands.npz",allow_pickle=False) as bands:
        names,valid = bands["names"],bands["valid"]
    require(len(names)==COUNT[group],"wrong corpus")
    with ZipFile(WORK/f"{group}_feature_pts.zip") as points, ZipFile(WORK/f"{group}_images.zip") as rgb:
        pi,ri = index(points),index(rgb)
        features = np.lib.format.open_memmap(path,mode="w+",shape=(len(names),*SHAPE,25),dtype=np.float32)
        for i,name in enumerate(names):
            root = ElementTree.fromstring(points.read(pi[name]))
            pts = np.array([(float(p.get("x")),float(p.get("y"))) for p in root.iter("FeaturePoint")
                            if p.get("category")=="Wrist"])
            image = cv2.imdecode(np.frombuffer(rgb.read(ri[name]), np.uint8),cv2.IMREAD_COLOR)
            band = forearm_band(pts,image.shape[:2])
            if band is None:
                require(not valid[i].any(),"unexpected missing band")
                features[i]=0
            else:
                require(np.array_equal(valid[i],band[2]),"baseline misaligned")
                features[i] = inputs(image,pts,band)
        features.flush()
    print("inputs",group,len(names),flush=True)


if __name__=="__main__":
    for dataset in DATASETS:
        build(dataset)
