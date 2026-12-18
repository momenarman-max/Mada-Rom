"""Local-only tools for independent numerical references. No network or camera inputs."""
from pathlib import Path
import csv
import json
import hashlib
import numpy as np

T=Path('.tools')
root=T/'study10'
dest=root/'models'
dest.mkdir(exist_ok=True)
read=lambda path: json.loads(Path(path).read_bytes())
digest=lambda path: hashlib.sha256(Path(path).read_bytes()).hexdigest()

def save(path, obj):
    path.write_text(json.dumps(obj,ensure_ascii=False,allow_nan=False,indent=2),encoding='utf8')

def stats(errors):
    e=np.abs(np.asarray(errors,dtype=float).flatten())
    if not len(e):return dict(n=0)
    assert np.isfinite(e).all()
    return dict(n=len(e),mean=float(e.mean()),median=float(np.median(e)),
                p95=float(np.percentile(e,95)),maximum=float(e.max()),below9=int(sum(e<9)))

def compare(y,old,new,circular=False):
    def gap(a):
        d=a-y
        return abs((d+180)%360-180) if circular else abs(d)
    x=gap(old)
    z=gap(new)
    assert np.isfinite(y).all() and np.isfinite(new).all()
    matched=np.isfinite(old)
    a=x[matched]
    b=z[matched]
    return dict(base=stats(a),paired=stats(b),total=stats(z),
                better=int(sum(b<a)),same=int(sum(b==a)),worse=int(sum(b>a)),
                new_only=int(np.count_nonzero(~matched)))

def export(name,rows):
    assert rows
    with (root/(name+'.csv')).open('w',encoding='utf-8-sig',newline='') as fh:
        out=csv.DictWriter(fh,fieldnames=rows[0].keys())
        out.writeheader()
        out.writerows(rows)

def save_model(name,meta,**arr):
    path=dest/(name+'.npz')
    np.savez_compressed(path,**arr)
    save(dest/(name+'.json'),dict(meta,hash=digest(path)))
    print('locked',name,digest(path)[:14],flush=True)

def load_model(name):
    path=dest/(name+'.npz')
    spec=read(dest/(name+'.json'))
    assert spec['hash']==digest(path)
    return spec,np.load(path,allow_pickle=False)
