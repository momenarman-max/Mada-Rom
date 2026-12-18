"""Infer the OpenSim pro_sup displacement vs. its N-pose anchor, using only RGB features."""
import sys
from common import *
from learn import fit, predict, report
sources=T/'forearm10'
records=read(sources/'bodytrack.json')
unit=lambda x:x/max(1.e-8,float(np.linalg.norm(x)))

def arm(a,b,shoulder,elbow,wrist,thumb,index,pinky,side):
    # Mirror the vectors, not the reference. Each person's labels use same convention.
    flip=np.array([1 if side=='right' else -1,1,1])
    up=unit((b-a)*flip)
    upper=unit((elbow-shoulder)*flip)
    lower=unit((wrist-elbow)*flip)
    t,u,v=[unit((p-wrist)*flip) for p in (thumb,index,pinky)]
    transverse=unit((index-pinky)*flip)
    radial=unit(np.cross(upper,lower))
    normal=unit(np.cross(lower,radial))
    lateral=unit(np.cross(lower,up))
    bases=np.stack([radial,normal,lower,up,lateral,unit(np.cross(lower,lateral))])
    projections=np.stack([t,u,v,transverse])@bases.T
    return np.r_[up,upper,lower,t,u,v,transverse,projections.ravel(),upper@lower]

def dataset(group,kind):
    cache={}
    xx=[];yy=[];baseline=[];names=[];raw=[];missing=[]
    for row in records:
        if row['split']!=group:continue
        subject=row['subject']
        if subject not in cache:
            f=sources/(subject+'.json')
            cache[subject]={(q['name'],q['side']):q for q in read(f)}
        for side in ['left','right']:
            q=cache[subject][(row['name'],side)]
            assert q['sha']==row['sha'] and q['proSup']==row[side] and abs(q['offset']-(row[side]-90))<1e-8
            name=row['name']+'-'+side
            if kind=='mobile':
                p=q['pose']
                if not p:
                    missing.append(name)
                    continue
                def pt(i):
                    return np.array([p[i]['x']*640,p[i]['y']*480,p[i]['z']*640])
                body=[(pt(23)+pt(24))/2,(pt(11)+pt(12))/2]
                features=body+[pt(i+int(side=='right')) for i in [11,13,15,21,19,17]]
            else:
                p=row['bodytrack']
                features=[np.array(p[k]) for k in ['torso','neck']+[side+'_'+j for j in ('shoulder','elbow','wrist','thumb_tip','index_knuckle','pinky_knuckle')]]
            xx.append(arm(*features,side))
            yy.append([q['offset']])
            baseline.append([q['zoom']['a11']])
            raw.append([q['raw']['a11']])
            names.append(name)
    print(kind,group,len(names),'missing',len(missing),'raw v9',np.isfinite(np.array(raw,float)).sum(),flush=True)
    return np.array(xx),np.array(yy),np.array(baseline,float),names
def run(kind,group):
    name='proSup-'+kind
    if group=='train':
        x,y,_,n=dataset('train',kind)
        a,b,_,m=dataset('validation',kind)
        assert {s[:3] for s in n}.isdisjoint({s[:3] for s in m})
        fit(name,x,y,a,b,development_subjects=sorted(set(i[:3] for i in n+m)))
    else:
        spec,model=load_model(name)
        x,y,base,n=dataset(group,kind)
        assert set(spec['development_subjects']).isdisjoint({s[:3] for s in n})
        return report(name,group,n,['11'],y,base,predict(x,model),model['radius'])
if __name__=='__main__':
    for k in ['mobile','bodytrack']:run(k,sys.argv[1])
