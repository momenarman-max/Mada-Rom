"""Apply all previously frozen heads without tuning on the last captures."""
import sys
import images, margin, rotation, hand
from common import *
from learn import report,predict
def fingers():
    margin.external_hand()
    images.plan['unseen']={'39':0}
    images.run('umeNN','unseen')
    spec,m=load_model('hand')
    d=read(root/'u39-paired.json')
    vals=[(hand.feature(r,int(k),b),[r['expected'][k]],[b],r['name']+'-'+k)
          for r in d for k,b in r['angles'].items() if b is not None]
    if vals:
        x,y,a,n=zip(*vals)
        report('hand','unseen',n,['same'],np.asarray(y),np.asarray(a),predict(np.asarray(x),m),m['radius'])
def forearm():
    q=read(T/'forearm10'/'confirmation-bodytrack.json')
    assert {r['sha'] for r in q}.isdisjoint({r['sha'] for r in rotation.records})
    assert {r['subject'] for r in q}.isdisjoint({r['subject'] for r in rotation.records})
    rotation.records=q
    for name in ['mobile','bodytrack']:rotation.run(name,'confirmation')
    margin.evaluate('proSup-mobile','rotationExtra',*rotation.dataset('confirmation','mobile'))
def extra():
    rows=[]
    for g in ('extra1','extra2'):
        rows+=read(T/'finger10'/g/'paired.json')
    vals=[(hand.feature(r,int(k),b),[r['expected'][k]],[b],r['name']+'-'+k)
          for r in rows for k,b in r['angles'].items() if b is not None]
    x,y,a,n=zip(*vals)
    _,m=load_model('hand')
    report('hand','extra',n,['same'],np.array(y),np.array(a),predict(np.asarray(x),m),m['radius'])
    margin.evaluate('hand','gloveExtra',np.array(x),np.array(y),np.array(a),n)
def projection():
    folder=T/'holdout10'
    d=read(folder/'detections.json')
    original=list(csv.DictReader((root/'blind.csv').open(encoding='utf-8-sig')))
    q={r['name']:r for r in d}
    valid=[v for v in original if v['movement']!='11' and v['v9']!='']
    x=np.array([hand.feature(q[v['name']],int(v['movement']),float(v['v9'])) for v in valid])
    a=np.array([[float(v['v9'])] for v in valid])
    y=np.array([[float(v['reference'])]for v in valid])
    s=margin.shift('hand',x,a)
    r=compare(y,a,s,circular=True)
    print('projection',r)
    save(root/'margin-projection.json',r)
    export('margin-projection',[dict(name=v['name'],id=v['movement'],v9=v['v9'],trial=float(b[0]),reference=v['reference']) for v,b in zip(valid,s)])
if __name__=='__main__':
    for cmd in sys.argv[1:]:
        {'arm':forearm,'hand':fingers,'extra':extra,'projection':projection}[cmd]()
