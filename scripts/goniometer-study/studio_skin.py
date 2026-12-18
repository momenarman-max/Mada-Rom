"""Second stage. PALM studio-only recalibration on the first 60 subjects.
Raw V12 and first-pass V13 results remain in Background-13.csv.
"""
import csv
import cv2
import numpy as np
from context_test import PALM, SETS, new_people, DEST, axes, stats, inputs, forearm_band
from context_train import train, infer, load_model
from wrist import ROOT, require

LAST="holdout"
SETS[LAST]=(1,30,"ea1c11efeebba1d9b13f4e8f644dc8b09ae78d06f6457e4fb93025219626b2fe")


def records(k):
    path=DEST/f"{k}-features.npy"
    with np.load(PALM/f"{k}.npz",allow_pickle=False) as f:
        persons,files,points=[f[a] for a in ("subjects","files","points")]
        valid=f["valid"]
    if not path.exists():
        features=[]
        for i,file in enumerate(files):
            image=np.rot90(cv2.imdecode(np.frombuffer((PALM/file).read_bytes(),np.uint8),
                                      cv2.IMREAD_COLOR),SETS[k][0])
            band=forearm_band(points[i],image.shape[:2])
            require(np.array_equal(band[2],valid[i]),"strip mismatch")
            features.append(inputs(image,points[i],band))
        np.save(path,np.array(features),allow_pickle=False)
    return np.load(path,allow_pickle=False),valid,persons


def fit():
    data=[records(k) for k in ("palm","reserve")]
    features,valid,persons=[np.concatenate(group) for group in zip(*data)]
    mask=np.concatenate([np.load(PALM/f"{k}.npz",allow_pickle=False)["mask"] for k in ("palm","reserve")])
    require(len(set(persons))==len(persons)==60, "unexpected participant count")
    rng=np.random.default_rng(420)
    split=rng.permutation(len(persons))%5
    post=np.empty(valid.shape,dtype=np.float32)
    models=[]
    for fold in range(5):
        held=split==fold
        selected=valid&~held[:,None,None]&(rng.random(valid.shape)<.22)
        model=train(features[selected],mask[selected].astype(np.float32),730+fold)
        models.append(model)
        post[held]=infer(features[held],model)
        np.savez(DEST/f"studio{fold}.npz",mean=model[0],scale=model[1],**{f"p{i}":p for i,p in enumerate(model[2])})
    np.savez(DEST/"studio-training.npz",subjects=persons,split=split,votes=axes(post,valid),prob=post)
    return models


def studio_rule(old,votes):
    center=np.median(votes,axis=1,keepdims=True)
    allow=(np.ptp(votes,axis=1,keepdims=True)<1)&(abs(old-center)>2.5)
    return np.where(allow,old+.85*(center-old),old)


def report(k,old,truth,votes):
    candidate=studio_rule(old,votes)
    require(np.array_equal(np.isfinite(candidate),np.isfinite(old)), "coverage drift")
    d0=abs(old-truth[:,None])
    d1=abs(candidate-truth[:,None])
    use=np.isfinite(d0)
    row=dict(dataset=k,images=len(truth),reference=int(np.isfinite(truth).sum()),
             common_people=int(use.any(1).sum()),comparisons=int(use.sum()),
             max_before=np.nanmax(d0),max_after=np.nanmax(d1),
             mean_before=np.nanmean(d0),mean_after=np.nanmean(d1),
             ge9_before=int((d0>=9).sum()),ge9_after=int((d1>=9).sum()),
             improved=int((d1<d0-1e-9).sum()),worse=int((d1>d0+1e-9).sum()))
    print(row)
    np.savez(DEST/f"{k}-studio.npz",old=old,candidate=candidate,votes=votes,truth=truth)
    return row


def evaluate():
    rows=[]
    with np.load(DEST/"studio-training.npz",allow_pickle=False) as training:
        ids=training["subjects"]
        start=0
        for key in ("palm","reserve"):
            with np.load(DEST/f"{key}-results.npz",allow_pickle=False) as data:
                end=start+len(data["old"])
                require(np.array_equal(ids[start:end],data["subjects"]),"subject order")
                rows.append(report(key,data["old"],data["truth"],training["votes"][start:end]))
                start=end
    x,valid,people=records(LAST)
    require(not np.isin(people,ids).any() and len(set(people))==30,"new subject required")
    maps=np.mean([infer(x,load_model(DEST/f"studio{n}.npz")) for n in range(5)],axis=0)
    votes=axes(maps,valid)
    np.save(DEST/"locked-votes.npy",votes,allow_pickle=False)
    data=new_people(LAST)
    require(np.array_equal(data[1],people),"holdout alignment")
    stats(LAST,*data)
    rows.append(report(LAST,data[2],data[-1],votes))
    with (ROOT/"docs/Studio-13.csv").open("w",newline="",encoding="utf-8-sig") as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


if __name__=="__main__":
    cv2.setNumThreads(1)
    fit()
    evaluate()
