"""Spatial elbow regression from four projected views. Never fit on the tested person."""
from functools import lru_cache
from pathlib import Path
import hashlib,json
import numpy as np
from arm16 import DB,DETECTORS,require,angles,wrap

OUT=DB/"study18"
ARCHIVE=("subject","bend","final")
NEW=("hold","verify")
load=lambda f:json.loads(f.read_bytes())
hashfile=lambda f:hashlib.sha256(f.read_bytes()).hexdigest()
source=lambda tag:DB/(tag+("17" if tag in ARCHIVE else "18"))
body=lambda tag:DB/("body17" if tag in ARCHIVE else "body18")/tag


def describe(r,side,mirror):
    if r["status"]!="ok" or len(r["landmarks"])!=1:
        return None
    pts=r["landmarks"][0]
    s=1-side if mirror else side
    w,h=r["width"],r["height"]
    points=np.array([[p["x"]*w,p["y"]*h,p["z"]*w] for p in pts])
    shoulder,elbow,wrist=points[np.array([11,13,15])+s]
    torso=points[23+s]-shoulder
    a,b=elbow-shoulder,wrist-elbow
    norm=lambda v:np.linalg.norm(v[:2])
    u,v,height=norm(a),norm(b),norm(torso)
    gap=norm(points[11]-points[12])
    if min(u,v,height,gap)<6:return None
    # Local orientation relative to the torso survives image roll.
    def dot(x,y):
        return (x[:2]@y[:2])/(norm(x)*norm(y))
    def signed(x,y):
        return (x[0]*y[1]-x[1]*y[0])/(norm(x)*norm(y))*(1 if s==1 else -1)
    bend=np.degrees(np.arctan2(signed(a,b),dot(a,b)))
    dz1,dz2=a[2]/u,b[2]/v
    delta=np.degrees(np.arctan(dz1)-np.arctan(dz2))
    conf=min(min(pts[i+s]["visibility"],pts[i+s]["presence"]) for i in [11,13,15])
    # No absolute pixel position, background, exercise label, side, or subject identity.
    return np.array([abs(bend),bend,dot(a,torso),dot(b,torso),signed(torso,a),signed(torso,b),
                     v/u,u/height,v/height,gap/height,dz1,dz2,abs(delta),delta,
                     np.hypot(bend,delta*.25),conf])


@lru_cache(None)
def features(tag):
    files=load(source(tag)/"filenames.json")
    tables=[load(body(tag)/(k+".json")) for k in DETECTORS]
    require(all(set(t)==set(files) for t in tables),"incomplete projected views")
    rows=[]
    for n in files:
        for side in range(2):
            votes=[describe(t[n],side,"mirror" in k) for t,k in zip(tables,DETECTORS)]
            keep=[v for v in votes if v is not None]
            if not keep:
                rows.append(np.full(21,np.nan))
                continue
            med=np.median(keep,axis=0)
            spread=np.median(abs(np.asarray(keep)-med),axis=0)
            rows.append(np.r_[med,spread[[0,2,6,10,11]]])
    return np.stack(rows)


@lru_cache(None)
def labels(tag):
    folder=source(tag)
    items=load(folder/("manifest.json" if tag=="train" else "manifest3d.json"))
    require([r["file"] for r in items]==load(folder/"filenames.json"),"file order")
    require(all([a["side"] for a in r["arms"]]==["left","right"] for r in items),"arm order")
    ids=np.repeat([r["subject"] for r in items],2)
    y=np.array([a["elbow_bend_deg"] for r in items for a in r["arms"]])
    require(np.isfinite(y).all(),"missing 3D references")
    return ids,y


def basis(x):
    # Absolute estimated bend, motion plane, segment proportions, depth and dispersion.
    return x[:,[0,2,3,4,5,6,7,8,9,10,11,12,14,16,18]]


def kernel(a,b):
    sq=np.square(a[:,None]-b[None]).mean(2)
    return np.exp(-sq*.75)


def fit_one(features,labels,subjects,mask):
    # Each participant contributes equal weight regardless of missing detections.
    x=basis(features[mask])
    y=labels[mask]
    ids=subjects[mask]
    unique,ix,count=np.unique(ids,return_inverse=True,return_counts=True)
    w=1/count[ix]
    w/=w.mean()
    mean=np.average(x,axis=0,weights=w)
    sd=np.sqrt(np.average((x-mean)**2,axis=0,weights=w)).clip(.01)
    z=((x-mean)/sd).clip(-4,4)
    center=np.average(y,weights=w)
    # Compare absolute and residual predictions with ridge and radial kernels.
    k=kernel(z,z)
    residual=y-x[:,0]
    target=np.stack([y-center,residual],axis=1)
    dual=np.linalg.solve(k+np.diag(.15/w),target)
    linear=np.linalg.solve(z.T@(z*w[:,None])+np.eye(z.shape[1])*(len(x)*.1),z.T@(target*w[:,None]))
    return dict(contributors=unique,mean=mean,sd=sd,std_train=z,center=center,
                dual=dual,linear=linear,extent=x[:,0].max())


def fit():
    x=features("train")
    ids,y=labels("train")
    ok=np.isfinite(x).all(1)
    require(len(set(ids))==9 and len(ids)==312,"expected training set")
    for omit in [*sorted(set(ids)),"new"]:
        use=ok&(ids!=omit)
        model=fit_one(x,y,ids,use)
        require(omit not in model["contributors"],"subject leakage")
        np.savez(OUT/f"spatial-{omit}.npz",**model)
    print("training",len(x),ok.sum(),len(set(ids)),flush=True)


def regress(x,ids):
    vals=np.full((len(ids),4),np.nan)
    similarity=np.full(len(ids),np.nan)
    inside=np.zeros(len(ids),bool)
    for person in sorted(set(ids)):
        path=OUT/f"spatial-{person}.npz"
        if not path.exists():path=OUT/"spatial-new.npz"
        use=(ids==person)&np.isfinite(x).all(1)
        with np.load(path,allow_pickle=False) as m:
            require(person not in m["contributors"],"tested on training person")
            data=basis(x[use])
            z=((data-m["mean"])/m["sd"]).clip(-4,4)
            k=kernel(z,m["std_train"])
            offset=np.stack([np.full(len(z),m["center"]),data[:,0]],axis=1)
            vals[use]=np.hstack([k@m["dual"]+offset,z@m["linear"]+offset])
            similarity[use]=k.max(1)
            inside[use]=data[:,0]<=m["extent"]
    return np.clip(vals,0,180),similarity,inside


def spatial_candidates(tag,projected):
    """Separate spatial outputs. The 2D baseline and all missing observations stay intact."""
    x=features(tag)
    ids=np.repeat([r["subject"] for r in load(source(tag)/"manifest.json")],2)
    q,sim,in_range=regress(x,ids)
    prior=abs(projected[:,1])
    result={"projected":prior}
    available=in_range&np.isfinite(q).all(1)&np.isfinite(prior)
    for j,k in enumerate(("kernel","kernel_residual","ridge","ridge_residual")):
        result[k]=np.where(available,q[:,j],prior)
    consensus=np.median(q,axis=1)
    step=consensus-prior
    votes=np.min((q-prior[:,None])*np.sign(step[:,None]),axis=1)
    agreement=available&(votes>4.5)&(sim>.35)
    near=(prior<9)&(x[:,0]<9)&(x[:,16]<4.5)&(x[:,12]>45)
    # A small projected angle can conceal a bend out of the image plane.
    # Use the torso vector to recognize a lowered arm, without guessing the exercise.
    lowered=(x[:,2]>0)&(x[:,3]>0)
    strong=near&lowered&agreement
    def update(mask,factor,cap):
        return np.where(mask,prior+np.clip(step*factor,-cap,cap),prior)
    result.update(median=np.where(available,consensus,prior),
                  partial=update(agreement,.5,9),
                  foreshortened=update(near&agreement,.5,9),
                  lowered=update(strong,.5,9),
                  modest=update(strong,.25,4.5),
                  consistent=update(strong&(votes>9),.5,9))
    # Compare a pooled lower quartile for arm-down poses to the individual
    # model. Never use an evaluated person's own repetitions as a prior.
    train=features("train")
    persons,angles3d=labels("train")
    peers=(train[:,0]<9)&(train[:,2]>0)&(train[:,3]>0)&(train[:,12]>45)
    quartile=np.zeros_like(prior)
    for person in np.unique(ids):
        sample=angles3d[peers&(persons!=person)]
        require(len(sample)>20,"insufficient peer support")
        quartile[ids==person]=np.percentile(sample,25)
    small=near&lowered&available&(prior<4.5)&(consensus>prior)
    reserve=np.maximum(quartile-prior,0)
    result["quartile"]=np.where(small&~strong,prior+.5*reserve,result["lowered"])
    result["floor"]=np.where(small&~strong,prior+reserve,result["lowered"])
    return result,(q,sim,x)


if __name__=="__main__":
    fit()
