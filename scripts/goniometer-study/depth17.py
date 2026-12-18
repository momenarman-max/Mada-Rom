"""Secondary depth experiment. Fit only on Ex1, excluding the evaluated participant altogether."""
import numpy as np
from audit17 import evaluate,write
from batch17 import read,DB,OUT,SIDES,POINTS,DETECTORS,require,angles
from trust17 import proposals

def input_features(tag,d):
    # No reference labels, participant identifiers or test poses enter the features.
    root=DB/"body17"/tag
    names=read(DB/(tag+"17")/"filenames.json")
    tables=[read(root/(key+".json")) for key in DETECTORS]
    rows=[]
    for g,s in zip(d["groups"],d["side"]):
        batch=[]
        for k,t in zip(DETECTORS,tables):
            r=t[names[g]]
            if r["status"]!="ok" or len(r["poses"])!=1:
                batch.append([np.nan]*3)
                continue
            arm=r["poses"][0][SIDES[1-s if "mirror" in k else s]]
            p=np.array([[arm[key][j] for j in "xyz"] for key in POINTS])
            p[:,1]*=r["height"]/r["width"]
            u,v=np.diff(p,axis=0)
            theta=np.degrees(np.arctan2(np.linalg.norm(np.cross(u,v)),u@v))
            batch.append([theta,abs(u[2])/max(1e-6,np.linalg.norm(u)),abs(v[2])/max(1e-6,np.linalg.norm(v))])
        rows.append(batch)
    data=np.ma.median(np.ma.masked_invalid(np.array(rows)),axis=1).filled(np.nan)
    p=proposals(d)[0]
    bend=abs(angles(p)[...,1])
    base=abs(d["baseline"][:,1])
    return np.column_stack([base,np.ma.median(np.ma.masked_invalid(bend),axis=1).filled(np.nan),
                             bend[:,8],bend[:,9],data])


def pack(tag):
    d,p,_,_=evaluate(tag)
    x=input_features(tag,d)
    records=read(DB/(tag+"17")/"manifest3d.json")
    codes=np.array([records[i]["subject"] for i in d["groups"]])
    y=np.array([records[i]["arms"][s]["elbow_bend_deg"] for i,s in zip(d["groups"],d["side"])])
    return x,codes,y,abs(p["limited_bend"][:,1])


def train_depth(x,y):
    valid=np.isfinite(x).all(1)
    z=x[valid]
    mean=z.mean(0)
    sd=z.std(0).clip(.01)
    mat=(z-mean)/sd
    center=y[valid].mean()
    # Regularize correlated votes on a small, clustered sample.
    coef=np.linalg.solve(mat.T@mat+len(z)*.25*np.eye(mat.shape[1]),mat.T@(y[valid]-center))
    return mean,sd,center,coef,z[:,0].max()


def run(tags):
    x,ids,y,_=pack("subject")
    table=[]
    for tag in tags:
        xx,codes,ref,before=pack(tag)
        after=before.copy()
        for code in sorted(set(codes)):
            keep=ids!=code
            require(code not in ids[keep],"person in training")
            mean,sd,center,coeff,limit=train_depth(x[keep],y[keep])
            np.savez(OUT/f"depth-without-{code}.npz",mean=mean,sd=sd,center=center,coeff=coeff,
                     limit=limit,contributors=sorted(set(ids[keep])))
            # Do not extrapolate beyond the observed range of projected elbow bends.
            apply=(codes==code)&np.isfinite(xx).all(1)&np.isfinite(before)&(xx[:,0]<=limit)
            after[apply]=np.clip(center+((xx[apply]-mean)/sd)@coeff,0,180)
        require(np.array_equal(np.isfinite(before),np.isfinite(after)),"coverage")
        a,b=abs(before-ref),abs(after-ref)
        print(tag,"3D angle count",np.isfinite(a).sum(),"improved",(b<a).sum(),"worse",(b>a).sum(),
              "mean",np.nanmean(a),np.nanmean(b),"max",np.nanmax(a),np.nanmax(b),"over",(a>=9).sum(),(b>=9).sum())
        for j,code in enumerate(codes):
            table.append([tag,code,j//2%6,SIDES[j%2],ref[j],before[j],after[j],a[j],b[j]])
    write("Depth","group participant bin side reference_3d prior3d_input proposed error_before error_after",table)

if __name__=="__main__":
    import sys
    run(sys.argv[1:] or ["subject","bend","final"])
