"""Final candidate, fit only on the original training sets. Test after saving the artifact.
The empirical margin is a decision heuristic, not a certified error bound.
"""
import sys
from common import *
from learn import predict
from hand import feature
import hand, rotation

def distances(x,z):
    return np.maximum(0,(x*x).sum(1)[:,None]+(z*z).sum(1)[None,:]-2*x@z.T)

def both(m,net,x):
    z=np.clip((x-m['mean'])/m['sd'],-4,4)
    k=np.exp(-distances(z,m['X'])/m['scale'])
    a=k@m['w']+m['ybar']
    b=np.median(predict(x,net),axis=0)
    return a,b

def fit(group):
    if group=='hand':
        loader=hand.dataset
    else:
        loader=lambda s:rotation.dataset(s,'mobile')
    x,y,_,train=loader('train')
    v,b,_,validation=loader('validation')
    assert set(train).isdisjoint(validation)
    spec,net=load_model(group)
    sd=np.maximum(x.std(0),.03)
    mu=x.mean(0)
    z=np.clip((x-mu)/sd,-4,4)
    D=distances(z,z)
    scale=np.median(D)
    k=np.exp(-D/scale)
    w=np.linalg.solve(k+np.eye(len(y))*.15,y-y.mean(0))
    m=dict(X=z,w=w,scale=scale,mean=mu,sd=sd,ybar=y.mean(0))
    v1,v2=both(m,net,v)
    # Error outside the closed interval covering kernel + neural estimates.
    deviation=np.maximum(0,np.maximum(np.minimum(v1,v2)-b,b-np.maximum(v1,v2)))
    # Finite validation quantile, no independent-frame assumption.
    margin=float(np.quantile(deviation,.95,method='higher'))
    save_model(group+'-margin',dict(n_train=len(x),n_validation=len(v),net=spec['hash'],margin=margin),**m)
    print('margin',group,margin)

def shift(group,x,base):
    spec,m=load_model(group+'-margin')
    ref,net=load_model(group)
    assert ref['hash']==spec['net']
    u,v=both(m,net,x)
    t=spec['margin']
    lo=np.minimum(u,v)-t
    hi=np.maximum(u,v)+t
    # Keep readings if compatible with either calibrated model. Otherwise move
    # only halfway to the nearest envelope boundary. No drop or imputation.
    return np.where(base<lo,(lo+base)/2,np.where(base>hi,(hi+base)/2,base))

def evaluate(group,name,x,y,base,labels):
    valid=np.isfinite(base)
    new=shift(group,x,base)
    assert np.array_equal(valid,np.isfinite(new))
    result=compare(y[valid],base[valid],new[valid])
    result['attempts']=len(base)
    result['missing']=int((~valid).sum())
    print(name,result['base'],result['paired'],result['better'],result['worse'])
    save(root/('margin-'+name+'.json'),result)
    export('margin-'+name,[dict(id=q,reference=t[0],v9=a[0] if v[0] else '',prediction=b[0] if v[0] else '') for q,t,a,b,v in zip(labels,y,base,new,valid)])

def external_hand():
    rows=read(root/'u39-paired.json')
    data=[]
    for r in rows:
        for k,b in r['angles'].items():
            if b is not None:
                data.append((feature(r,int(k),b),[r['expected'][k]],[b],r['name']+'-'+k))
    if not data:
        print('no eligible readings')
        save(root/'margin-user39.json',dict(attempts=len(rows)*14,missing=len(rows)*14))
        return
    x,y,a,n=zip(*data)
    evaluate('hand','user39',np.array(x),np.array(y),np.array(a),n)
    r=read(root/'margin-user39.json')
    r.update(attempts=len(rows)*14,missing=len(rows)*14-len(data))
    save(root/'margin-user39.json',r)

if __name__=='__main__':
    if sys.argv[1]=='fit':
        for group in ('hand','proSup-mobile'):fit(group)
    if sys.argv[1]=='known':
        for g in ('test','confirmation'):
            evaluate('hand',g,*hand.dataset(g))
        evaluate('proSup-mobile','rotation',*rotation.dataset('holdout','mobile'))
    if sys.argv[1]=='external':external_hand()
