"""Subject-blocked research benchmark of the forearm outline in HGR.
Uses public annotated wrist endpoints to place the same sampling bands in each
image and mask. It cannot estimate clinical ROM or validate anatomical degrees.
"""
import numpy as np
import cv2
from hand_edges import WORK, COUNT, direction, index, forearm_band, ZipFile, ElementTree, require

BINS = 32
PROBS = (.05,.2,.5,.8,.95)


def sample(group):
    cv2.setNumThreads(1)
    path = WORK/f"{group}_bands.npz"
    if path.exists():
        with np.load(path, allow_pickle=False) as f:
            return f["names"],f["codes"],f["mask"],f["valid"],f["angles"]
    values = []
    with ZipFile(WORK/f"{group}_feature_pts.zip") as points, ZipFile(WORK/f"{group}_images.zip") as rgb, ZipFile(WORK/f"{group}_skin.zip") as labels:
        pi,ri,li = index(points),index(rgb),index(labels)
        require(len(pi)==COUNT[group] and pi.keys()==ri.keys()==li.keys(),"unpaired")
        for name in sorted(pi):
            root = ElementTree.fromstring(points.read(pi[name]))
            pts = np.array([(float(p.get("x")),float(p.get("y"))) for p in root.iter("FeaturePoint")
                            if p.get("category")=="Wrist"])
            image = cv2.imdecode(np.frombuffer(rgb.read(ri[name]), np.uint8),cv2.IMREAD_COLOR)
            mask = cv2.imdecode(np.frombuffer(labels.read(li[name]), np.uint8),cv2.IMREAD_GRAYSCALE)
            require(mask.shape==image.shape[:2], "alignment error")
            band = forearm_band(pts,mask.shape)
            if band is None:
                values.append((name,np.zeros((17,291),np.int32),np.zeros((17,291),bool),
                               np.zeros((17,291),bool),[np.nan]*4))
                continue
            r,c,valid,_,_ = band
            b,g,red = image[r,c].astype(np.int32).transpose(2,0,1)
            code = ((b//8)*BINS+(g//8))*BINS+(red//8)
            old = [direction((red-b>k)&(red-g>7)&(red>53),band) for k in (18,22,26)]
            target = mask[r,c]<128
            values.append((name,code,target,valid,[direction(target,band),*old]))
    result = tuple(np.array(a) for a in zip(*values))
    np.savez(path,**dict(zip(["names","codes","mask","valid","angles"],result)))
    return result


def hist(codes,labels,valid):
    counts = np.bincount((codes+labels*BINS**3)[valid],minlength=2*BINS**3)
    return counts.reshape(2,BINS,BINS,BINS).astype(float)


def classifier(counts):
    # Smooth the three color axes without wrapping at zero or 255.
    density = counts.copy()
    for axis in (1,2,3):
        d = np.moveaxis(density,axis,-1)
        padding = np.pad(d, ((0,0),)*3+((1,1),))
        smoothed = (padding[...,2:]+2*d+padding[...,:-2])/4
        density = np.moveaxis(smoothed,-1,axis)
    bg,fg = density.reshape(2,-1)
    return (fg+1)/(bg+fg+2)


def measure(models, codes, valid):
    votes = []
    for code, allowed in zip(codes,valid):
        band = None,None,allowed,np.linspace(.6,1.4,17),np.linspace(-1.45,1.45,291)
        posterior = models[code]
        votes.append([direction(posterior>t,band) for t in PROBS])
    return np.array(votes)


def learn(group="hgr2b"):
    names,codes,mask,valid,angles = sample(group)
    ids = np.array([n.split("_")[-2] for n in names])
    folds = np.unique(ids)
    votes = np.full((len(ids),len(PROBS)),np.nan)
    require(len(folds)==18, "unexpected subjects")
    per_user = {s:hist(codes[ids==s],mask[ids==s],valid[ids==s]) for s in folds}
    for held in folds:
        training = sum(h for k,h in per_user.items() if k!=held)
        test = ids==held
        votes[test] = measure(classifier(training),codes[test],valid[test])
    np.savez(WORK/f"{group}_folds.npz",names=names,votes=votes,angles=angles)
    np.save(WORK/"color.npy",classifier(sum(per_user.values())),allow_pickle=False)
    print("fit on 17 subjects per fold, held out",len(folds),"subjects")
    summarize(angles,votes)


def summarize(angles, votes):
    errors = abs(np.hstack([angles[:,1:],votes])-angles[:,:1])
    for i,e in enumerate(errors.T):
        print(i,np.isfinite(e).sum(),round(float(np.nanmax(e)),3),round(float(np.nanmean(e)),3),int((e>=9).sum()))


if __name__=="__main__":
    learn()
