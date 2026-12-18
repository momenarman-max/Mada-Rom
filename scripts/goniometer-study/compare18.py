"""Frozen study-17 replay and new set assembly for paired comparisons."""
from spatial18 import OUT,ARCHIVE,NEW,source,body,load,hashfile,labels
from batch17 import records,prior_result,join,require,OLD,DB,np
from trust17 import predict
from agreement17 import additional
from limit17 import limit_bend

PRIOR=("history","trial","confirm",*ARCHIVE)
LOCKS={
 "test":("8f549c9f7503f705ed99de9fc5191c44c263d5c5af6c7d073bb29f871bead12c","7e6bc2d11727167895ab6333c91902c5e22fd16c6d8b8316b215a5b2903fd79a"),
 "verify":("77c953dbda78d46d1e0ed4271c64b5d1445a53e9563e4d70fc794d199038382e","9136982b1f29a28beb6cf2d4b71625a07e1d3de657ef2ba6898958ab98d725cc"),
 "hold":("5980c8134f6f6511ebdcbf60f46948225c28af2b155c15a8efdd91088454a308","a90d69119997a8a0827fdd8bc3cd97f5bb93cba601fc677b7c79e0e8a24f02ac"),
}

def pack(tag):
    root=source(tag)
    first,second=LOCKS[tag]
    require(hashfile(root/"manifest3d.json")==second,"reference file drift")
    items=records(((root.name,18,first),))
    d=prior_result(tag,items,detector_folder=body(tag),alternate_file=OUT/f"{tag}-medium.json")
    large=load(OUT/f"{tag}-large.json")
    require(set(large)=={r["file"] for r in items},"incomplete large detector pass")
    predictions=[]
    for j,s in zip(d["groups"],d["side"]):
        row=large[items[j]["file"]]
        predictions.append(np.full((2,3,3),np.nan) if row is None else np.array(row)[:,np.array([5,7,9])+s])
    d["large"]=np.stack(predictions)
    p,i=predict(d)
    plus=additional(d,p["extended"],i)
    d["previous"]=limit_bend(d,plus["heading_vote"])
    require(np.array_equal(np.isfinite(d["baseline"]),np.isfinite(d["previous"])),"lost reading")
    np.savez(OUT/f"{tag}.npz",**d)
    return d

def dataset(tag):
    if tag in (*NEW,"test"):
        with np.load(OUT/f"{tag}.npz",allow_pickle=False) as archive:
            return {k:archive[k] for k in archive.files}
    d=join(OLD if tag=="history" else [tag])
    with np.load(DB/"study17"/f"{tag}-results.npz",allow_pickle=False) as previous:
        d["previous"]=previous["limited_bend"]
    return d

if __name__=="__main__":
    import sys
    for tag in sys.argv[1:]:
        d=pack(tag)
        print(tag,len(d["previous"]),np.isfinite(d["previous"][:,1]).sum())
