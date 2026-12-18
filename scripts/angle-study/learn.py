"""Multi-output regression heads. Fit and choose ONLY using designated development people / tasks."""
from common import *

def fit_neural(x,y,seed,width=64,epochs=100):
    rng=np.random.default_rng(seed)
    sizes=[x.shape[1],width,48,24,y.shape[1]]
    w=[rng.normal(0,(1.6/(a+b))**.5,(a+1,b)) for a,b in zip(sizes,sizes[1:])]
    m=[np.zeros_like(a) for a in w]
    v=[np.zeros_like(a) for a in w]
    step=0
    for epoch in range(epochs):
        order=rng.permutation(len(y))
        for ix in np.array_split(order,max(1,(len(x)+47)//48)):
            step+=1
            a=x[ix]
            stack=[]
            for n,W in enumerate(w):
                z=np.column_stack([a,np.ones(len(a))])
                a=z@W
                mask=None
                if n<3:
                    a=np.tanh(a)
                    mask=(rng.random(a.shape)>.12)/.88
                    slope=mask*(1-a*a)
                    a=a*mask
                else:slope=None
                stack.append((z,slope))
            # Robust absolute tails with a quadratic core in normalized units.
            d=np.clip(a-y[ix],-0.65,0.65)/len(ix)
            for j in [3,2,1,0]:
                z,slope=stack[j]
                if slope is not None:d*=slope
                dw=z.T@d+2e-4*w[j]
                d=d@w[j][:-1].T
                m[j]=.9*m[j]+.1*dw
                v[j]=.999*v[j]+.001*dw*dw
                w[j]-=(.002*(1-.8*epoch/epochs))*m[j]/(1-.9**step)/(np.sqrt(v[j]/(1-.999**step))+1e-8)
    return w

def forward(x,w):
    for i,W in enumerate(w):
        x=x@W[:-1]+W[-1]
        if i<3:x=np.tanh(x)
    return x

def predict(x,m):
    a=np.clip((x-m['center'])/m['sd'],-4,4)
    if 'reduce' in m:a=a@m['reduce']
    models=[forward(a,[m[f'w{seed}_{k}'] for k in range(4)]) for seed in range(5)]
    return np.stack(models)*m['ys']+m['ym']

def fit(name,x,y,a,b,**attrs):
    assert len(x)==len(y) and len(a)==len(b)
    assert all(np.isfinite(v).all() for v in [x,y,a,b])
    mu=x.mean(0)
    sd=np.maximum(x.std(0),.03)
    X=np.clip((x-mu)/sd,-4,4)
    sy=np.maximum(y.std(0),8)
    yc=y.mean(0)
    m=dict(center=mu,sd=sd,ym=yc,ys=sy)
    # Training-only PCA for image descriptors, never for pose vectors.
    if x.shape[1]>160:
        e,v=np.linalg.eigh(X@X.T)
        keep=np.flatnonzero(e>1e-6)[-96:]
        proj=X.T@v[:,keep]/np.sqrt(e[keep])
        m['reduce']=proj*np.sqrt(len(X)/e[keep])
        X=X@m['reduce']
    for k,seed in enumerate([17,37,59,107,211]):
        for j,w in enumerate(fit_neural(X,(y-yc)/sy,seed)):
            m[f'w{k}_{j}']=w
    pred=predict(a,m)
    med=np.median(pred,axis=0)
    # A conservative empirical margin for each movement, not a guaranteed bound.
    radius=np.quantile(abs(med-b),.95,axis=0,method='higher')
    m['radius']=radius
    spec=dict(n_train=len(x),n_val=len(a),val=stats(med-b),per_joint_radius=radius.tolist(),**attrs)
    print(name,spec['val'],flush=True)
    save_model(name,spec,**m)

def safe_switch(base,pred,radius):
    med=np.median(pred,axis=0)
    # Change a measured number only for large, unanimous disagreements.
    unanimous=(np.min(pred,axis=0)>base)|(np.max(pred,axis=0)<base)
    use=unanimous & (abs(base-med)>2*radius) & (np.ptp(pred,axis=0)<=radius)
    return np.where(use,med,base)

def report(name,split,labels,ids,y,base,pred,radius):
    assert y.shape==base.shape==pred.shape[1:]==(len(labels),len(ids))
    assert len(labels)==len(set(labels))
    med=np.median(pred,axis=0)
    alt=safe_switch(base,pred,radius)
    valid=np.isfinite(base)
    assert np.array_equal(valid,np.isfinite(alt))
    result=compare(y,base,med)
    result['guarded']=compare(y[valid],base[valid],alt[valid])
    result['guarded']['no_measurement']=int(np.sum(~valid))
    result['worst']=labels[np.unravel_index(abs(med-y).argmax(),y.shape)[0]]
    result['model_hash']=read(dest/(name+'.json'))['hash']
    out=name+'-'+split
    save(root/(out+'.json'),result)
    export(out,[dict(sample=s,movement=id,target=y[i,j],v9=base[i,j] if valid[i,j] else '',
                     new=med[i,j],conservative=alt[i,j] if valid[i,j] else '')
                for i,s in enumerate(labels) for j,id in enumerate(ids)])
    print(out,result['total'], 'overlap',result['paired']['n'],'guarded',
          result['guarded']['better'],result['guarded']['worse'],flush=True)
    return result
