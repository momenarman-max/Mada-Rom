"""Test V13 against the same projected visible-skin reference and V12 output.
The old HGR data were used for rule selection. PALM is separate, with
registration-derived anchors and masks, not independent anatomical ground truth.
"""
import csv
import cv2
import numpy as np
from wrist import ROOT, checksum, require
from context_skin import DEST, WORK, DATASETS, inputs
from context_train import load_model, infer
from hand_edges import forearm_band, direction, candidates
from edge_test import correct_edges, green_background
from skin import measure

PALM = ROOT/".tools/mask13"
SETS = {
    "palm": (1,36,"12bec95ef9539e2f2a9fefa682817b085e4fa932a02cf5ce06bc3f7c6c483808"),
    "reserve": (3,24,"e82a42864892e54821e35be80c3cae0c13d46a7e0d66ffe9ff3f84feb19c8707"),
}


def refine(old,votes):
    middle=np.median(votes,axis=1,keepdims=True)
    spread=np.ptp(votes,axis=1,keepdims=True)
    deviation=abs(old-middle)
    # Large disagreement with coherent posterior masks, or an unstable
    # permissive threshold converging on the predicted axis as it tightens.
    large=(spread<6)&(deviation>20)
    shrinking=(spread<2)&(deviation>=7)&(deviation[:,:1]-deviation[:,2:]>2)
    return np.where(large|shrinking,old+.85*(middle-old),old)


def axes(prob,valid):
    results=[]
    for field,v in zip(prob,valid):
        band=None,None,v,np.linspace(.6,1.4,17),np.linspace(-1.45,1.45,291)
        results.append([direction(field>t,band) for t in (.4,.5,.6)])
    return np.array(results)


def hgr(group):
    with np.load(WORK/f"{group}_evaluated.npz",allow_pickle=False) as f:
        old,truth,names=f["proposed"],f["angles"][:,0],f["names"]
    with np.load(WORK/f"{group}_bands.npz",allow_pickle=False) as f:
        valid=f["valid"]
        require(np.array_equal(f["names"],names),"different image order")
    subjects=np.array([n.split("_")[-2] for n in names])
    posterior=np.load(DEST/f"{group}-probs.npy",allow_pickle=False)
    return names,subjects,old,axes(posterior,valid),truth


def new_people(group):
    rotate,count,digest=SETS[group]
    path=PALM/f"{group}.npz"
    require(checksum(path)==digest,"different source")
    with np.load(path,allow_pickle=False) as f:
        names,people,files,points,codes,valid=[f[k] for k in ["names","subjects","files","points","codes","valid"]]
        expected_pixels=f["bgr"]
    require(len(set(people))==len(names)==count,"duplicate participants")
    models=[load_model(DEST/f"net{n}.npz") for n in range(4)]
    prev=[];probs=[];bands=[]
    for i,filename in enumerate(files):
        require((PALM/str(filename)).resolve().parent==PALM.resolve(),"untrusted path")
        image=np.rot90(cv2.imdecode(np.frombuffer((PALM/str(filename)).read_bytes(),np.uint8),cv2.IMREAD_COLOR),rotate)
        band=forearm_band(points[i],image.shape[:2])
        require(band is not None and np.array_equal(band[2],valid[i]),"invalid strip")
        pixels=image[band[0],band[1]]
        require(np.array_equal(pixels[valid[i]],expected_pixels[i][valid[i]]),"wrong orientation")
        prev.append(candidates(pixels,band)[0])
        features=inputs(image,points[i],band)
        probs.append(np.mean([infer(features,m) for m in models],axis=0))
        bands.append(band)
    v11=np.array(prev)
    v12=correct_edges(v11,measure(np.load(WORK/"color.npy",allow_pickle=False),codes,valid))
    old=np.where(green_background(codes,valid)[:,None],v12,v11)
    votes=axes(probs,valid)
    # Freeze inference results before reading the reference.
    np.savez(DEST/f"{group}-inference.npz",old=old,votes=votes,proposal=refine(old,votes),names=names)
    with np.load(path,allow_pickle=False) as f:
        target=np.array([direction(label,band) for label,band in zip(f["mask"],bands)])
    return names,people,old,votes,target


def stats(group,names,persons,old,votes,truth):
    proposal=refine(old,votes)
    require(np.array_equal(np.isfinite(old),np.isfinite(proposal)),"coverage changed")
    prev=abs(old-truth[:,None])
    err=abs(proposal-truth[:,None])
    np.savez(DEST/f"{group}-results.npz",old=old,votes=votes,proposal=proposal,
             truth=truth,names=names,subjects=persons)
    rows=[]
    for j in (0,1,2,None):
        use=np.isfinite(err)
        if j is not None:
            use[:,np.arange(3)!=j]=False
        e0,e=prev[use],err[use]
        row=dict(group=group,setting=18+4*j if j is not None else "all",images=len(names),
                 people=len(set(persons)),reference=int(np.isfinite(truth).sum()),
                 comparable_images=int(use.any(1).sum()),comparable_people=len(set(persons[use.any(1)])),
                 comparisons=len(e),before_max=float(e0.max()) if len(e) else None,
                 after_max=float(e.max()) if len(e) else None,
                 before_mae=float(e0.mean()) if len(e) else None,after_mae=float(e.mean()) if len(e) else None,
                 before_ge9=int((e0>=9).sum()),after_ge9=int((e>=9).sum()),
                 improved=int((e<e0-1e-9).sum()),worsened=int((e>e0+1e-9).sum()))
        rows.append(row)
    print(rows[-1],flush=True)
    return rows


def main():
    cv2.setNumThreads(1)
    rows=[]
    for group in DATASETS:
        rows.extend(stats(group,*hgr(group)))
    people=set()
    for group in SETS:
        data=new_people(group)
        require(not people.intersection(data[1]),"overlap between PALM cohorts")
        people.update(data[1])
        rows.extend(stats(group,*data))
    with (ROOT/"docs/Background-13.csv").open("w",newline="",encoding="utf-8-sig") as f:
        w=csv.DictWriter(f,fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)


if __name__=="__main__":
    main()
