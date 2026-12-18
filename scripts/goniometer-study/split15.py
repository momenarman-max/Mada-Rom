"""Offline PALM boundary and split-mask study. Freeze people across both camera views."""
import cv2
import numpy as np
from body_skin14 import ORIGINAL, SOURCE, OUT as PREV, geometric_angles
from test14 import FILES, NEW
from second14 import SECOND, SOURCE as OTHER
from context_train import train, infer
from wrist import require, ROOT

OUT = ROOT / ".tools/study15"
PALM = (*ORIGINAL, *NEW, *OTHER)
CUTS = (.2,.3,.4,.5,.6,.7,.8,.9)


def source(k):
    if k in ORIGINAL:
        return SOURCE / (k+".npz")
    if k in NEW:
        return FILES / (k+".npz")
    return SECOND / ("locked"+k[-1]+".npz")


def camera(k):
    return 3 if k in ("blind3","reserve") or (k not in ORIGINAL and k.endswith("3")) else 6


def collect(keys=PALM):
    data = {n:[] for n in ("bgr","valid","mask","points","people","previous","truth","view")}
    for k in keys:
        with np.load(source(k),allow_pickle=False) as s, np.load(PREV/f"{k}-scores.npz",allow_pickle=False) as f:
            require(np.array_equal(s["subjects"], f["people"]), "person order mismatch")
            for field in ("bgr","valid","mask","points"):
                data[field].append(s[field])
            data["view"].append(np.full(len(f["people"]),camera(k)))
            data["people"].append(f["people"])
            data["truth"].append(f["truth"])
            data["previous"].append(f["new"])
    return {k:np.concatenate(v) for k,v in data.items()}


def features(rgb,valid,points,view):
    # Exposure, smooth shade, hue and normalized location in the apparent arm.
    # No wrist/forearm masks are read by the classifier at inference.
    x = rgb.astype(np.float32)
    b,g,r = x.transpose(2,0,1)
    bright = x.mean(2)
    lo = (r-b>17)&(r-g>6)&(r>46)&valid
    widths = np.maximum(lo.sum(1),1)[:,None]
    cog = (lo*np.arange(x.shape[1])).sum(1)[:,None]/widths
    support = np.broadcast_to(widths,bright.shape)
    relative = (np.arange(x.shape[1])-cog)/widths
    shade = x[lo] if lo.any() else x.reshape(-1,3)
    high = np.maximum(np.percentile(shade,85,axis=0),1)
    base = [b,g,r,r-g,g-b,r-b,(r-g)/(g+5),(r-b)/(b+5),
            (r-b)/(r+5),r/(bright+4),g/(bright+4),b/(bright+4),
            relative,abs(relative),support,lo]
    base.extend(((x+2)/(high+2)).transpose(2,0,1))
    for w in (7,25,69):
        v = cv2.blur(x,(w,5))
        light = v.mean(2)
        base.extend([light,bright-light,bright/(light+2),v[:,:,2]-v[:,:,0],
                     (v[:,:,2]-v[:,:,1])/(v[:,:,2]+2),cv2.blur(lo.astype(np.float32),(w,5))])
    offset = np.broadcast_to(np.linspace(-1.45,1.45,291), bright.shape)
    dist = np.broadcast_to(np.linspace(.6,1.4,17)[:,None], bright.shape)
    center = points.mean(0)
    size = np.linalg.norm(points[0]-points[1])
    base.extend([offset,dist,(center[0]+size*offset)/2048,(center[1]+size*dist)/2448,
                 np.full_like(bright,float(view==6)),np.full_like(bright,size/2048)])
    return np.stack(base,axis=2).astype(np.float32)


def folds(people):
    ids, idx = np.unique(people, return_inverse=True)
    return (np.random.default_rng(1501).permutation(len(ids)) % 5)[idx]


def run():
    cv2.setNumThreads(1)
    OUT.mkdir(exist_ok=True)
    d = collect()
    people = d["people"]
    require(len(people)==384 and len(set(people))==257, "wrong roster")
    fold = folds(people)
    matrix = np.stack([features(*vals) for vals in zip(d["bgr"],d["valid"],d["points"],d["view"])])
    rng = np.random.default_rng(15001)
    scores = np.zeros(d["valid"].shape, np.float32)
    for j in range(5):
        test = fold==j
        require(not set(people[test]).intersection(people[~test]), "person leakage")
        use = (rng.random(d["valid"].shape)<.17)&d["valid"]&~test[:,None,None]
        model = train(matrix[use],d["mask"][use].astype(np.float32),1510+j)
        np.savez(OUT/f"shadow{j}.npz",mean=model[0],scale=model[1],**{f"p{t}":w for t,w in enumerate(model[2])})
        scores[test] = infer(matrix[test],model)
        print(j,len(set(people[test])),int(use.sum()),flush=True)
    require(np.isfinite(scores).all(),"missing output")
    np.savez(OUT/"shadow.npz",people=people,folds=fold,scores=scores,
             angles=geometric_angles(scores,d["valid"],CUTS))


if __name__=="__main__":
    run()
