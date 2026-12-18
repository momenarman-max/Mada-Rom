"""NumPy MLP, subject-grouped out-of-fold predictions for foreground pixels."""
import numpy as np
from context_skin import DATASETS, DEST, WORK, SHAPE, require

def sigmoid(z):
    return 1/(1+np.exp(-np.clip(z,-25,25)))


def forward(x,p):
    a = np.maximum(x@p[0]+p[1],0)
    b = np.maximum(a@p[2]+p[3],0)
    return a,b,sigmoid(b@p[4]+p[5])


def train(x,labels,seed):
    rng = np.random.default_rng(seed)
    mean=x.mean(0,dtype=np.float64).astype(np.float32)
    scale=x.std(0,dtype=np.float64).astype(np.float32).clip(.001)
    x = ((x-mean)/scale).clip(-6,6)
    params=[]
    for i,j in [(x.shape[1],32),(32,16),(16,1)]:
        params.extend([rng.normal(0,np.sqrt(2/i),(i,j)).astype(np.float32),np.zeros(j,np.float32)])
    m=[np.zeros_like(p) for p in params]
    v=[np.zeros_like(p) for p in params]
    t=0
    for epoch in range(16):
        order=rng.permutation(len(labels))
        for start in range(0,len(order),512):
            ix=order[start:start+512]
            data=x[ix]
            a,b,probs=forward(data,params)
            g=(probs-labels[ix,None])/len(data)
            g2=(g@params[4].T)*(b>0)
            g1=(g2@params[2].T)*(a>0)
            grads=[data.T@g1,g1.sum(0),a.T@g2,g2.sum(0),b.T@g,g.sum(0)]
            t+=1
            rate=.003 if epoch<12 else .001
            for j,grad in enumerate(grads):
                m[j]=.9*m[j]+.1*grad
                v[j]=.999*v[j]+.001*grad**2
                params[j] -= rate*np.sqrt(1-.999**t)/(1-.9**t)*m[j]/(np.sqrt(v[j])+1e-8)
    return mean,scale,params


def infer(x,model):
    mean,scale,p = model
    z=x.reshape(-1,x.shape[-1])
    prob=forward(((z-mean)/scale).clip(-6,6),p)[-1]
    return prob.reshape(x.shape[:-1])


def load_model(path):
    with np.load(path,allow_pickle=False) as data:
        return data["mean"],data["scale"],[data[f"p{i}"] for i in range(6)]


def appearance(x):
    # Shadowed skin may extend beyond the usual arm width.
    return np.delete(x,[17,18],axis=-1)


def run(appearance_only=False):
    rng=np.random.default_rng(781)
    features={}
    samples,labels,groups=[],[],[]
    users={}
    for key in DATASETS:
        features[key]=np.load(DEST/f"{key}-inputs.npy",mmap_mode="r",allow_pickle=False)
        with np.load(WORK/f"{key}_bands.npz",allow_pickle=False) as data:
            valid,mask,names=data["valid"],data["mask"],data["names"]
        users[key] = np.array([int(n.split("_")[-2][2:]) for n in names])
        for i,person in enumerate(users[key]):
            active=np.flatnonzero(valid[i])
            if not len(active):
                continue
            take=rng.choice(active,min(len(active),96),replace=False)
            samples.append(features[key][i].reshape(-1,25)[take])
            labels.append(mask[i].ravel()[take])
            groups.extend([person]*len(take))
    all_x=np.vstack(samples)
    y=np.concatenate(labels).astype(np.float32)
    prefix = "appearance-" if appearance_only else ""
    if appearance_only:
        all_x=appearance(all_x)
    group=np.array(groups)
    out={k:np.full((len(ids),*SHAPE),np.nan,dtype=np.float32) for k,ids in users.items()}
    for fold in range(4):
        use=(group%4)!=fold
        model=train(all_x[use],y[use],(90 if appearance_only else 50)+fold)
        np.savez(DEST/f"{prefix}net{fold}.npz",mean=model[0],scale=model[1],**{f"p{i}":w for i,w in enumerate(model[2])})
        for key in DATASETS:
            test=np.flatnonzero((users[key]%4)==fold)
            require(not np.isin(users[key][test],group[use]).any(),"participant overlap")
            for i in range(0,len(test),6):
                block=test[i:i+6]
                x=features[key][block]
                out[key][block]=infer(appearance(x) if appearance_only else x,model)
        print("completed fold",fold,int(use.sum()),flush=True)
    for key,maps in out.items():
        require(np.isfinite(maps).all(),"prediction gap")
        np.save(DEST/f"{prefix}{key}-probs.npy",maps,allow_pickle=False)


if __name__=="__main__":
    run()
    run(appearance_only=True)
