"""Separate stress panel: signed 2D image projection, not flexion or a rotation instrument.
This intentionally tests whether replacing a signed display with a physical prediction
would preserve v9's existing projection behavior. No model fitting in this script.
"""
import math
import hand
from common import *
from learn import predict, safe_switch
folder=T/'holdout10'
def reference(p,k):
    if k==11:chain=[17,5]
    elif k<21:chain=[1,2,3] if k==17 else [2,3,4]
    else:
        b=5+4*((k-21)//6)
        j=((k-21)%6)//2
        chain=[0 if j==0 else b+j-1,b+j,b+j+1]
    ray=lambda a,b:math.degrees(math.atan2(p[b][1]-p[a][1],p[b][0]-p[a][0]))
    z=ray(*chain)+90 if k==11 else ray(*chain[1:])-ray(*chain[:2])
    return ((-z if k in (17,19) else z)+180)%360-180

def run():
    _,m=load_model('hand')
    assert digest(folder/'manifest.json')=='b92e1399bfc67c786444274df993f36a7509760156ac94a669b16a7c46052f99'
    assert digest(folder/'detections.json')=='f816b7e774b5dc55ae768dcd1c53e163f751e2d02b35be7fe6b7aad280bb5929'
    det=read(folder/'detections.json')
    meta=read(folder/'manifest.json')
    original=read(folder/'angles.json')
    records=[];x=[];positions=[]
    for r,ref in zip(det,meta,strict=True):
        assert r['name']==ref['id'] and r['side']=='right'
        for k in [11,*range(17,45,2)]:
            y=reference(ref['points'],k)
            raw=r['frames'][str(k)]
            a=None if raw is None else raw['angle']
            prev=original[len(records)]
            assert (r['name'],k,a)==(prev['name'],prev['id'],prev['angle'])
            if a is not None and k!=11:
                x.append(hand.feature(r,k,a));positions.append(len(records))
            records.append(dict(name=r['name'],movement=k,reference=y,v9=a,trial=a,guarded=a))
    assert len(records)==1920
    pred=predict(np.array(x),m)
    med=np.median(pred,axis=0)
    conservative=safe_switch(np.array([[records[i]['v9']] for i in positions]),pred,m['radius'])
    for i,u,v in zip(positions,med,conservative):
        records[i]['trial']=float(u[0]);records[i]['guarded']=float(v[0])
    summary={}
    for group,keys in {'all':[11,*range(17,45,2)],'palm':[11],'thumb':[17,19],'fingers':list(range(21,45,2))}.items():
        selected=[r for r in records if r['movement'] in keys]
        valid=[r for r in selected if r['v9'] is not None]
        args=[np.array([r[f] for r in valid]) for f in ('reference','v9','trial','guarded')]
        v=compare(*args[:3],circular=True)
        w=compare(args[0],args[1],args[3],circular=True)
        worst=max(valid,key=lambda r:abs((r['v9']-r['reference']+180)%360-180))
        summary[group]=dict(attempts=len(selected),old=v['base'],prediction=v['paired'],worse=v['worse'],better=v['better'],
                            guarded=w['paired'],guarded_worse=w['worse'],guarded_better=w['better'],worst=worst)
        print(group,len(selected),v['base'],v['paired']['maximum'],v['worse'],w['worse'])
    export('blind',records)
    save(root/'blind.json',summary)
if __name__=='__main__':run()
