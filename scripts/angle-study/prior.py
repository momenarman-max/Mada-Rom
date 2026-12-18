from common import *
from hand import feature
from margin import shift

def paired():
    rows=[row for split in ('old','development','check','final','extra')
          for row in read(T/'angle9'/f'hand-{split}-v9.json')]
    table={(r['name'],r['id']):r for r in rows}
    original=read(root/'prior-angles.json')
    detection=read(root/'prior-detections.json')
    assert len(original)==len(rows)==len(table)==4650
    assert len(detection)==310
    positions=[];X=[]
    for v in detection:
        for id,f in v['frames'].items():
            k=(v['name'],int(id))
            r=table[k]
            assert (None if f is None else f['angle'])==r['angle'],k
            if id=='11' or not f:continue
            X.append(feature(v,int(id),f['angle']))
            positions.append(r)
    assert len(X)==len([r for r in rows if r['angle'] is not None and r['id']!=11])
    y,a=[np.array([[r[field]] for r in positions]) for field in ('expected','angle')]
    new=shift('hand',np.array(X),a)
    result=compare(y,a,new,circular=True)
    result['attempts']=len(rows)-310
    print(result)
    save(root/'margin-old.json',result)
    export('margin-old',[dict(name=row['name'],id=row['id'],v9=row['angle'],reference=row['expected'],trial=n[0]) for row,n in zip(positions,new)])
if __name__=='__main__':paired()
