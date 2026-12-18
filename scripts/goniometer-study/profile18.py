"""Leave-person-out auxiliary regression for strongly side-on camera views."""
from spatial18 import OUT,source,load,features,require,spatial_candidates,np

def shape(x):
    # Absolute angle, orientation to torso, foreshortening and estimated depth.
    return x[:,[0,2,3,4,5,6,7,8,9,10,11,12,16]]

def fit():
    items=load(source("side")/"manifest.json")
    require([r["file"] for r in items]==load(source("side")/"filenames.json"),"profile order")
    x=features("side")
    ids=np.array([r["subject"] for r in items])
    y=np.array([r["arms"][1]["elbow_bend_deg"] for r in items])
    # Camera 17 sees the right arm nearest for the training sequences.
    use=x[1::2]
    valid=np.isfinite(use).all(1)&(use[:,9]<.4)
    require(len(ids)==72 and len(set(ids))==3,"profile roster")
    for code in [*sorted(set(ids)),"new"]:
        keep=valid&(ids!=code)
        xx=shape(use[keep])
        yy=y[keep]
        users=ids[keep]
        require(len(set(users))>=2 and code not in users,"profile leak")
        mean=xx.mean(0)
        sd=xx.std(0).clip(.02)
        z=(xx-mean)/sd
        bias=yy.mean()
        Y=np.column_stack([yy-bias,yy-xx[:,0]])
        coef=np.linalg.solve(z.T@z+np.eye(z.shape[1])*(.12*len(z)),z.T@Y)
        np.savez(OUT/f"profile-{code}.npz",train=z,angle=yy,ids=users,
                 mean=mean,sd=sd,bias=bias,coef=coef)
    print("profile training",valid.sum(),len(ids),flush=True)

def profile(tag,projected):
    ids=np.repeat([r["subject"] for r in load(source(tag)/"manifest.json")],2)
    base,(_,_,x)=spatial_candidates(tag,projected)
    start=base["quartile"]
    data=shape(x)
    q=np.full((len(ids),4),np.nan)
    side=(x[:,9]<.4)&np.isfinite(x).all(1)&np.isfinite(start)
    for code in np.unique(ids):
        path=OUT/f"profile-{code}.npz"
        if not path.exists():path=OUT/"profile-new.npz"
        active=(ids==code)&side
        if not active.any():continue
        with np.load(path,allow_pickle=False) as f:
            require(code not in f["ids"],"subject reused")
            xx=data[active]
            z=((xx-f["mean"])/f["sd"]).clip(-3,3)
            linear=z@f["coef"]+np.column_stack([np.full(len(z),f["bias"]),xx[:,0]])
            dist=((z[:,None]-f["train"][None])**2).mean(2)
            diff=(xx[:,None,0]-(f["train"][:,0]*f["sd"][0]+f["mean"][0]))/18
            kernel=np.exp(-.5*(dist+diff**2))
            vote=[]
            for person in np.unique(f["ids"]):
                match=f["ids"]==person
                weights=kernel[:,match]
                vote.append((weights@f["angle"][match])/weights.sum(1).clip(1e-16))
            q[active]=np.column_stack([linear,np.mean(vote,0),xx[:,0]])
    q=q.clip(0,180)
    main=np.median(q[:,:3],axis=1)
    step=main-start
    agreement=(q[:,:3]-start[:,None])*np.sign(step[:,None])
    united=side&(agreement.min(1)>9)
    above=side&(agreement.min(1)>4.5)&(abs(step)>18)
    joint=(q[:,3]-start)*np.sign(step)>9
    def adjust(mask,fraction,cap):
        return np.where(mask,start+np.clip(step*fraction,-cap,cap),start)
    results={"original":start,"direct":adjust(side,1,180),"major":adjust(united,.5,18),
             "extreme":adjust(above,.5,18),"anchored":adjust(united&joint,.5,18),
             "backed":adjust(above&joint,.5,18),"consensus":adjust(united&above,.5,18)}
    # In substantial projected flexion, use the median if every spatial
    # regressor supports a change. Leave small projected bends untouched.
    flexed=side&(start>30)&(agreement.min(1)>0)&(abs(step)>9)
    results["flexion"]=adjust(flexed,1,180)
    results["confirmed"]=adjust(flexed&joint,1,180)
    results["agreed"]=adjust(united&joint,1,180)
    return results,q

if __name__=="__main__":
    fit()
