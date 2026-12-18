"""New frames of existing subjects. Prior models were fit without any of these people.
Study 15 uses a subject-specific holdout fold. No transfer of clinical claims.
"""
import numpy as np
import cv2
from split15 import OUT, collect, features, folds, CUTS, require, geometric_angles, infer
from test14 import fresh
from context_train import load_model
from wrist import checksum
from guard15 import hypotheses

SOURCE = OUT/"additional"
GROUP = "additional6"
SHA = "6d7d43ce0a1523beb36881152399f95ab4a512dad0f102f46125eb1002e29c07"


def run():
    cv2.setNumThreads(1)
    require(checksum(SOURCE/"roster.json")=="17dca44e74e5e5cc7f181dfb115b2ff7513b1c4c73bc2bf984176048bb473a6e","different selected frames")
    history = collect()
    idx = dict(zip(history["people"],folds(history["people"])))
    people, truth, _, old = fresh(GROUP,(1,116,SHA),folder=SOURCE,output_folder=OUT)
    require(len(set(people))==116 and not set(people).intersection(history["people"][:130]),"prior training subject")
    with np.load(SOURCE/(GROUP+".npz"),allow_pickle=False) as f:
        valid = f["valid"]
        x = np.stack([features(b,v,w,6) for b,v,w in zip(f["bgr"],valid,f["points"])])
    fold = np.array([idx[p] for p in people])
    scores = np.zeros(valid.shape,np.float32)
    for j in range(5):
        test = fold==j
        require(not set(people[test]).intersection(history["people"][folds(history["people"])!=j]),"training overlap")
        scores[test] = infer(x[test],load_model(OUT/f"shadow{j}.npz"))
    angles = geometric_angles(scores,valid,CUTS)
    np.savez(OUT/"transfer.npz",people=people,truth=truth,previous=old,valid=valid,scores=scores,angles=angles,folds=fold)
    a = abs(old-truth[:,None])
    for gap, update, active, _ in hypotheses(scores,valid,angles,old):
        b = abs(update-truth[:,None])
        print("gap",gap,"paired images",np.isfinite(a).any(1).sum(),"pairs",np.isfinite(a).sum(),
              "changes",active.sum(),"improved",(b<a).sum(),"worse",(b>a).sum(),"max",np.nanmax(a),np.nanmax(b),
              "ge9",(a>=9).sum(),(b>=9).sum())


if __name__ == "__main__":
    run()
