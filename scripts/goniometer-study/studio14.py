"""Studio-specific calibration. Five participant folds, all V13 subjects for development.
Test-day/participant labels are never used as model inputs.
"""
import numpy as np
import cv2
from body_skin14 import PREV, OUT, SOURCE, ORIGINAL, contextual, geometric_angles
from context_train import train, infer, load_model
from hand_edges import forearm_band
from wrist import require

def studio_features(x,points,camera):
    # Studio-only: location and camera allow learning reflections and dark shadows.
    rows,cols,visible,_,axis=forearm_band(points,(2448,2048))
    cue=contextual(x)
    norm=np.broadcast_to(axis,rows.shape)
    texture=cv2.blur(x[:,:,16],(15,5))
    extra=np.stack([rows/2448,cols/2048,norm,texture,
                    np.full(rows.shape,int(camera==3))],axis=-1).astype(np.float32)
    return np.concatenate([cue,extra],axis=-1),visible


def inputs_for_group(k):
    image=np.load(PREV/f"{k}-features.npy",allow_pickle=False)
    with np.load(SOURCE/f"{k}.npz",allow_pickle=False) as d:
        pts,mask,valid,subjects=[d[v] for v in ("points","mask","valid","subjects")]
    camera=3 if k in ("blind3","reserve") else 6
    features,coverage=zip(*(studio_features(x,p,camera) for x,p in zip(image,pts)))
    require(np.array_equal(valid,coverage),"landmark mismatch")
    return np.stack(features),valid,subjects,mask


def run():
    OUT.mkdir(parents=True,exist_ok=True)
    rng=np.random.default_rng(140)
    packed=[inputs_for_group(k) for k in ORIGINAL]
    x,valid,people,mask=[np.concatenate(z) for z in zip(*packed)]
    require(len(set(people))==len(people)==130,"overlap")
    folds=rng.permutation(len(people))%5
    prob=np.zeros(valid.shape,np.float32)
    for i in range(5):
        test=folds==i
        use=(rng.random(valid.shape)<.26)&(~test[:,None,None])&valid
        require(not use[test].any(),"participant leakage")
        model=train(x[use],mask[use].astype(np.float32),1420+i)
        np.savez(OUT/f"studio{i}.npz",mean=model[0],scale=model[1],**{f"p{j}":v for j,v in enumerate(model[2])})
        prob[test]=infer(x[test],model)
        print("fold",i,int(use.sum()),"pixels",int(test.sum()),"people held out",flush=True)
    np.savez(OUT/"studio-dev.npz",people=people,folds=folds,prob=prob,valid=valid,
             angles=geometric_angles(prob,valid))


if __name__=="__main__":
    cv2.setNumThreads(1)
    run()
