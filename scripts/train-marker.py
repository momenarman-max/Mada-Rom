"""Offline colour classifier. No downloaded images, camera records or clinical labels.
Run from the repository root with Python 3.12 and NumPy 2.3.5.
"""
import os
os.environ['OPENBLAS_NUM_THREADS'] = '1'
os.environ['OMP_NUM_THREADS'] = '1'
import hashlib
import json
from pathlib import Path
import numpy as np

# Independent palettes for each split. A red/green/blue sticker is a class.
# Greys, warm backgrounds, and ambivalent mixed hues are negatives.
palettes = [
    [[225,28,32],[236,0,0],[195,23,44],[240,33,12],
     [42,198,48],[0,255,0],[40,173,72],[75,216,25],
     [33,51,218],[0,0,255],[49,34,190],[4,82,226]],
    [[190,23,27],[238,4,8],[225,35,54],[250,34,13],
     [29,190,34],[20,238,20],[14,158,51],[53,208,18],
     [22,39,198],[5,0,229],[42,32,211],[9,73,223]],
    [[209,35,25],[248,8,4],[229,33,46],[201,16,6],
     [48,170,58],[6,245,19],[21,177,57],[38,229,13],
     [34,55,190],[6,14,240],[29,13,167],[3,69,202]],
]
backgrounds = [
    [[211,211,211],[141,142,152],[219,144,117],[132,86,63],[255,162,7],[168,84,188],[90,202,210],[194,187,13],[223,126,167],[101,134,165],[80,107,86],[60,38,30]],
    [[218,218,222],[75,77,80],[233,152,121],[94,59,50],[217,141,9],[152,80,196],[90,189,183],[210,183,12],[194,98,127],[113,145,180],[93,117,90],[75,46,35]],
    [[150,151,149],[193,199,211],[225,143,116],[112,72,52],[247,154,5],[158,79,197],[91,174,199],[203,192,15],[223,114,151],[83,109,151],[79,116,85],[58,40,38]],
]
def sample(split,n):
    rng=np.random.default_rng(4300+split)
    palette=np.array(backgrounds[split]+palettes[split],dtype=np.float32)
    i=rng.integers(len(palette),size=n)
    y=np.maximum(0,(i-12)//4+1)
    gains=rng.uniform(.85,1.15,(n,3))
    light=rng.uniform(.27 if split==2 else .3,1.18,(n,1))
    rgb=palette[i]*light*gains+rng.normal(0,3.4,(n,3))+rng.uniform(0,13,(n,1))
    return np.clip(rgb,0,255).astype(np.uint8),y

def bins(x):
    r,g,b=(x.astype(np.int32)>>3).T
    return r*1024+g*32+b

def features(rgb):
    x=((rgb>>3).astype(np.float32)*8+4)
    return np.concatenate([x/128-1,x/x.max(axis=1,keepdims=True)*2-1],axis=1)

def baseline(rgb, dark=False):
    r,g,b=rgb.astype(np.float32).T
    return np.select([(r>(45 if dark else 100))&(r>1.8*np.maximum(g,b)),
                      (g>(45 if dark else 90))&(g>1.45*np.maximum(r,b)),
                      (b>(45 if dark else 105))&(b>1.55*np.maximum(r,g))],[1,2,3],0)
def metrics(predicted,y):
    neg=y==0
    pos=~neg
    return dict(correct_marker=float((predicted[pos]==y[pos]).mean()),
                background_false_positive=float((predicted[neg]!=0).mean()),
                wrong_colour=float(((predicted[pos]!=0)&(predicted[pos]!=y[pos])).mean()))

rng=np.random.default_rng(107)
dims=[6,48,48,48,32,24,16,4]
params=[]
for d,f in zip(dims,dims[1:]):
    params.extend([(rng.normal(0,np.sqrt(2/d),(d,f))).astype(np.float32),np.zeros(f,'f')])
def forward(x):
    layers=[x]
    for j in range(0,len(params),2):
        z=layers[-1]@params[j]+params[j+1]
        if j+2<len(params):
            layers.append(np.maximum(0,z))
    z-=z.max(1,keepdims=True)
    p=np.exp(z)
    return layers,p/p.sum(1,keepdims=True)

def fit():
    x,y=sample(0,180000)
    x=features(x)
    dev,labels=sample(1,30000)
    dev=features(dev)
    m=[np.zeros_like(v) for v in params]
    s=[np.zeros_like(v) for v in params]
    best=np.inf
    opt=None
    step=0
    for epoch in range(45):
        order=rng.permutation(len(x))
        for off in range(0,len(order),1024):
            idx=order[off:off+1024]
            a,g=forward(x[idx])
            g[np.arange(len(idx)),y[idx]]-=1
            g/=len(idx)
            step+=1
            lr=.0016*(1-epoch/50)*np.sqrt(1-.999**step)/(1-.9**step)
            for j in reversed(range(len(a))):
                weight=2*j
                dw=a[j].T@g
                db=g.sum(0)
                if j:
                    g=(g@params[weight].T)*(a[j]>0)
                for k,grad in [(weight,dw),(weight+1,db)]:
                    m[k]*=.9
                    m[k]+=.1*grad
                    s[k]*=.999
                    s[k]+=.001*grad*grad
                    params[k]-=lr*m[k]/(np.sqrt(s[k])+1.e-8)
        p=forward(dev)[1]
        loss=float(-np.log(p[np.arange(len(labels)),labels]+1e-10).mean())
        if loss<best-1.e-5:
            opt=[v.copy() for v in params]
            chosen=epoch+1
            best=loss
        if epoch%5==0:
            print('epoch',epoch+1,'held-out loss',round(loss,6),flush=True)
        if epoch+1-chosen>=10:break
    params[:]=opt
    return chosen,best

def export():
    chosen,loss=fit()
    grid=np.indices((32,32,32),dtype=np.uint8).reshape(3,-1).T*8
    prob=forward(features(grid))[1]
    scores=prob.max(1)
    labels=prob.argmax(1)
    dev,y=sample(1,30000)
    options=[]
    for threshold in [.75,.85,.9,.95,.98,.99,.995,.999,.9995,.9999]:
        table=np.where((scores>=threshold)&(grid.max(1)>=40),labels,0).astype(np.uint8)
        val=metrics(table[bins(dev)],y)
        if val['background_false_positive']<=.001:
            options.append((val['correct_marker'],threshold,table))
    if not options:raise ValueError('No operating point passes the validation limit')
    _,t,table=max(options,key=lambda item:item[:2])
    test,truth=sample(2,80000)
    score={'baseline':metrics(baseline(test),truth),'lower_threshold':metrics(baseline(test,True),truth),'neural':metrics(table[bins(test)],truth)}
    result={'architecture':dims,'split_sizes':[180000,30000,80000],'validation_loss':loss,'epoch':chosen,'confidence_threshold':t,'scores':score,'sha256':hashlib.sha256(table.tobytes()).hexdigest()}
    print(json.dumps(result,indent=2))
    if score['neural']['correct_marker']<score['baseline']['correct_marker'] or score['neural']['background_false_positive']>score['baseline']['background_false_positive']:raise ValueError('Holdout gate failed')
    Path('public/marker-colours.bin').write_bytes(table.tobytes())
    Path('docs/marker-evaluation.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
    Path('.tools').mkdir(exist_ok=True)
    np.savez('.tools/marker-weights.npz',*params)

if __name__=='__main__':
    export()
