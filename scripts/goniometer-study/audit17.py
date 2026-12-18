"""Paired evaluation. Keep trials without a detection and report each metric separately."""
import csv
import numpy as np
from batch17 import DB, OLD, COUNT, OUT, join, errors, require, records, TESTS
from trust17 import predict
from agreement17 import additional
from limit17 import limit_bend

METRICS=("heading","elbow")

def compare(d,pred):
    a,b=d["baseline"],d["truth"]
    require(np.array_equal(np.isfinite(a),np.isfinite(pred)),"lost or manufactured estimate")
    require(np.isfinite(b).all(),"absent reference")
    return errors(a,b),errors(pred,b)


def stats(phase,method,d,pred,mask=None):
    a,b=compare(d,pred)
    if mask is not None:
        a,b=a[mask],b[mask]
    rows=[]
    for j,key in enumerate(METRICS):
        old,new=a[:,j],b[:,j]
        keep=np.isfinite(old)
        good,bad=(new<old).sum(),(new>old).sum()
        def dist(x):
            return [np.nanmean(x),np.nanmedian(x),np.nanpercentile(x,95),np.nanmax(x),(x>=9).sum()]
        rows.append([phase,method,key,len(keep),keep.sum(),(~keep).sum(),good,bad,
                     keep.sum()-good-bad,*dist(old),*dist(new)])
    return rows


def show(phase,method,d,pred):
    rows=stats(phase,method,d,pred)
    print(phase,method,"improved,worse,max,>=9",[tuple([*r[6:8],round(r[-2],2),r[-1]]) for r in rows])
    return rows


def evaluate(phase):
    if phase=="history":
        d=join(OLD)
        cohorts=np.repeat(OLD,[COUNT[k] for k in OLD])
    else:
        d=join([phase])
        cohorts=np.repeat(phase,len(d["groups"]))
    predictions,diagnostics=predict(d,grouped=phase=="history")
    predictions.update(additional(d,predictions["extended"],diagnostics))
    predictions["limited_bend"]=limit_bend(d,predictions["heading_vote"])
    return d,predictions,diagnostics,cohorts


def write(name,header,rows):
    with open(DB.parent/"docs"/f"{name}-17.csv","w",newline="",encoding="utf-8") as f:
        writer=csv.writer(f)
        writer.writerow(header.split())
        writer.writerows(rows)


def export(phase,selected):
    d,preds,info,cohorts=evaluate(phase)
    rows=[]
    for tag,pred in preds.items():
        rows.extend(stats(phase,tag,d,pred))
    if phase=="history":
        for name in OLD:
            rows.extend(stats(name,selected,d,preds[selected],cohorts==name))
    keep=preds[selected]
    show(phase,selected,d,keep)
    a,b=compare(d,keep)
    details=[]
    for i,s in enumerate(cohorts):
        for j,metric in enumerate(METRICS):
            def fmt(val):
                return "" if not np.isfinite(val) else format(val,".10f")
            state=("missing" if not np.isfinite(a[i,j]) else "improved" if b[i,j]<a[i,j]
                   else "worse" if b[i,j]>a[i,j] else "unchanged")
            def angle(v):
                return fmt(abs(v) if j else v)
            details.append([s,int(d["groups"][i]%1000),("left","right")[d["side"][i]],metric,
                            angle(d["truth"][i,j]),angle(d["baseline"][i,j]),angle(keep[i,j]),
                            fmt(a[i,j]),fmt(b[i,j]),state])
    np.savez(OUT/f"{phase}-results.npz",**preds,**{"info_"+k:v for k,v in info.items()})
    return rows,details


def report(method,phases):
    summary,details=[],[]
    for phase in phases:
        rows,items=export(phase,method)
        summary.extend(rows)
        details.extend(items)
    write("Projection","group method metric eligible paired missing improved worse unchanged "
          "old_mean old_median old_p95 old_max old_ge9 new_mean new_median new_p95 new_max new_ge9",summary)
    write("Pairs","group photo_index side metric reference old new error_before error_after status",details)


if __name__=="__main__":
    import sys
    for name in sys.argv[1:]:
        d,preds,info,_=evaluate(name)
        for label,vals in preds.items():
            show(name,label,d,vals)
