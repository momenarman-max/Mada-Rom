"""Compare to V13 per photo and threshold. All attempts and missing data remain."""
import csv
import cv2
import numpy as np
from body_skin14 import PREV, OUT, ORIGINAL, DATASETS, geometric_angles, WORK
from context_skin import inputs
from context_train import infer,load_model
from context_test import axes
from edge_test import correct_edges,green_background
from guard14 import studio_update,background_update,ambiguity
from hand_edges import candidates,forearm_band,direction
from skin import measure
from studio14 import studio_features
from studio_confirm import guarded
from wrist import ROOT,require,checksum

FILES=ROOT/".tools/mask14"
NEW={
    "locked3":(3,24,"8aae6f81c29b9aa1dfc591e572a7b92cb8cba9f3229ddb91058afbdd1538c68d"),
    "locked6":(1,24,"15947bfa2ffc16879563d15fdb0fa0cd8b12fa0f8cd2a903b69a3633a10efa59"),
    "final3":(3,40,"05d2acac8485313a74d9d2fcbf3971dad4eddc14f9f5b2099de4ddd67badfd75"),
    "final6":(1,39,"650f837238484f4e65f245f41df62f250f66347c47c13cc6674ff748fb09081e"),
}


def ensemble(x,folder,name,count):
    return np.mean([infer(x,load_model(folder/f"{name}{i}.npz"))for i in range(count)],axis=0)


def fresh(group,info,folder=FILES,archive=None,output_folder=OUT):
    rotation,n,digest=info
    path=folder/f"{archive or group}.npz"
    require(checksum(path)==digest,"unexpected evaluation source")
    with np.load(path,allow_pickle=False) as f:
        people,files,points,valid,codes=[f[v] for v in ["subjects","files","points","valid","codes"]]
        expected=f["bgr"]
    require(len(people)==len(set(people))==n,"duplicate or missing IDs")
    old_values=[];feat=[];extra=[];bands=[]
    for i,filename in enumerate(files):
        file=folder/filename
        require(file.resolve().parent==folder.resolve(),"invalid path")
        image=np.rot90(cv2.imdecode(np.frombuffer(file.read_bytes(),np.uint8),cv2.IMREAD_COLOR),rotation)
        band=forearm_band(points[i],image.shape[:2])
        require(band is not None and np.array_equal(band[2],valid[i]),"different strip")
        pixels=image[band[0],band[1]]
        require(np.array_equal(pixels[valid[i]],expected[i][valid[i]]),"rotation error")
        old_values.append(candidates(pixels,band)[0])
        features=inputs(image,points[i],band)
        feat.append(features)
        extra.append(studio_features(features,points[i],3 if rotation==3 else 6)[0])
        bands.append(band)
    prior=np.array(old_values)
    v12=correct_edges(prior,measure(np.load(WORK/"color.npy",allow_pickle=False),codes,valid))
    base=np.where(green_background(codes,valid)[:,None],v12,prior)
    x=np.stack(feat)
    general=axes(ensemble(x,PREV,"net",4),valid)
    studio=axes(ensemble(x,PREV,"studio",5),valid)
    previous=guarded(base,studio,general)
    learned=geometric_angles(ensemble(np.stack(extra),OUT,"studio",5),valid)
    updated=studio_update(base,previous,studio,general,learned)
    # Predictions are saved before reading the published reference masks.
    np.savez(output_folder/f"{group}-predictions.npz",people=people,base=base,previous=previous,updated=updated,
             studio=studio,general=general,learned=learned)
    with np.load(path,allow_pickle=False) as f:
        truth=np.array([direction(label,band) for label,band in zip(f["mask"],bands)])
    return people,truth,previous,updated


def score(group,cohort,people,truth,previous,updated,flag=None):
    require(previous.shape==updated.shape==(len(truth),3),"lost cases")
    require(np.array_equal(np.isfinite(previous),np.isfinite(updated)),"coverage changed")
    prev=abs(previous-truth[:,None])
    err=abs(updated-truth[:,None])
    use=np.isfinite(prev)
    if flag is None:
        flag=np.zeros(len(truth),bool)
    np.savez(OUT/f"{group}-scores.npz",people=people,truth=truth,old=previous,new=updated,ambiguous=flag)
    row=dict(group=group,phase=cohort,images=len(truth),people=len(set(people)),
             usable_references=int(np.isfinite(truth).sum()),common_images=int(use.any(1).sum()),
             comparisons=int(use.sum()),before_max=float(prev[use].max()),after_max=float(err[use].max()),
             before_mae=float(prev[use].mean()),after_mae=float(err[use].mean()),
             before_ge9=int((prev>=9).sum()),after_ge9=int((err>=9).sum()),
             improved=int((err<prev-1e-9).sum()),worse=int((err>prev+1e-9).sum()),
             flagged_images=int(flag.sum()) if group in DATASETS else "")
    print(group,row["common_images"],row["comparisons"],round(row["before_max"],3),
          round(row["after_max"],3),row["before_ge9"],row["after_ge9"],row["improved"],row["worse"],flush=True)
    return row


def run():
    cv2.setNumThreads(1)
    rows=[]
    for key in DATASETS:
        with np.load(PREV/f"{key}-results.npz",allow_pickle=False) as data:
            ids,truth,previous,names=[data[k] for k in ("subjects","truth","proposal","names")]
        with np.load(WORK/f"{key}_bands.npz",allow_pickle=False) as source:
            require(np.array_equal(names,source["names"]),"different item order")
            valid=source["valid"]
        flag=ambiguity(np.load(OUT/f"{key}-context.npy",allow_pickle=False),
                       np.load(OUT/f"{key}-shade.npy",allow_pickle=False),valid)
        proposed=background_update(previous,np.load(OUT/f"{key}-context-angles.npy",allow_pickle=False))
        rows.append(score(key,"development",ids,truth,previous,proposed,flag))
    seen=set()
    start=0
    with np.load(OUT/"studio-dev.npz",allow_pickle=False) as dev:
        for k in ORIGINAL:
            with np.load(PREV/f"{k}-guard.npz",allow_pickle=False) as data:
                people,y,base,prev,studio,general=[data[n] for n in ("subjects","truth","old","new","studio","general")]
            require(not seen.intersection(people),"development subject reused")
            seen.update(people)
            end=start+len(people)
            require(np.array_equal(dev["people"][start:end],people),"development order")
            require(np.allclose(guarded(base,studio,general),prev,equal_nan=True),"V13 replay")
            prop=studio_update(base,prev,studio,general,dev["angles"][start:end])
            rows.append(score(k,"development",people,y,prev,prop))
            start=end
    for k,info in NEW.items():
        data=fresh(k,info)
        require(not seen.intersection(data[0]),"subject leakage")
        seen.update(data[0])
        rows.append(score(k,"unseen",*data))
    require(len(seen)==257,"wrong number of PALM participants")
    with (ROOT/"docs/Background-14.csv").open("w",encoding="utf-8-sig",newline="") as dest:
        writer=csv.DictWriter(dest,fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


if __name__=="__main__":
    run()
