"""Check per-reading equality, never treat a missing reading as a pass."""
import csv
import json
import numpy as np
from context_skin import DATASETS, DEST
from wrist import ROOT, checksum, require


def read(path):
    with path.open(encoding="utf-8-sig",newline="") as f:
        return list(csv.DictReader(f))


def main():
    sources=set()
    tables=read(ROOT/"docs/Confirmation-13.csv")+[
        row for row in read(ROOT/"docs/Background-13.csv") if row["setting"]=="all" and row["group"] in DATASETS]
    require(len(tables)==8,"lost subgroup")
    for row in tables:
        k=row["group"]
        hgr=k in DATASETS
        path=DEST/(k+("-results.npz" if hgr else "-guard.npz"))
        with np.load(path,allow_pickle=False) as f:
            y=f["truth"][:,None]
            old=f["old"]
            new=f["proposal" if hgr else "new"]
            ids=f["subjects"]
            if not hgr:
                require(not sources.intersection(ids) and len(set(ids))==len(ids),"subject leakage")
                sources.update(ids)
            if k=="hgr1":
                i=list(f["names"]).index("D_P_hgr1_id02_2")
                print("previous peak",abs(old[i]-y[i]),"now",abs(new[i]-y[i]))
        require(np.array_equal(np.isfinite(old),np.isfinite(new)), "lost or inflated coverage")
        prev=abs(old-y)
        diff=abs(new-y)
        common=np.isfinite(prev)
        require(int(row["comparisons"])==int(common.sum()), "wrong denominator")
        require(np.all(diff[common]<=prev[common]+1e-9),"a paired error increased")
        require(int(row["improved"])==int((diff<prev-1e-9).sum()),"improvement count")
        require(abs(float(row["after_max"])-np.nanmax(diff))<1e-9,"wrong maximum")
        print(k,"remaining above or equal to 9",int((diff>=9).sum()))
    require(len(sources)==130,"wrong PALM count")
    # Preserve the rejected, pre-guard result on the original 30-person test.
    require(int(read(ROOT/"docs/Studio-13.csv")[-1]["worse"])==2,"lost trial")
    panels=read(ROOT/"docs/Panels-13.csv")
    before=read(ROOT/"docs/Panels-12.csv")
    require(len(panels)==16 and len(before)==10,"missing wrist studies")
    for a,b in zip(before,panels):
        require(a["panel"]==b["panel"] and abs(float(a["difference"])-float(b["previous_error"]))<1e-9,
                "different reference")
    named=[r for r in panels if r["status"]!="missing"]
    require(len(named)==13 and all(float(r["error"])<=float(r["previous_error"])+1e-9 for r in named),
            "missing comparison or regression")
    require(sum(float(r["previous_error"])>=9 and float(r["error"])<9 for r in named)==4,"wrong recoveries")
    stress=read(ROOT/".tools/panel13/stress.csv")
    for mode in ["inputs","fit"]:
        rows=[r for r in stress if r["method"]==mode and not r["panel"].startswith("bmc")]
        print(mode,len(rows),"max",max(float(r["new"]) for r in rows),
              "regressions",sum(float(r["delta"])>1e-9 for r in rows))
    lock=(ROOT/".tools/angle9/release.lock").read_text(encoding="utf-8-sig").splitlines()
    require(lock==[checksum(ROOT/"lib"/f"{name}.ts").upper() for name in ("geometry","landmarkers","tracking")],
            "changed release")
    for source,n in [("proxy12/panels.json",10),("study13/controls.json",6)]:
        ctrl=json.loads((ROOT/".tools"/source).read_text(encoding="utf-8-sig"))["summary"]
        require(all(ctrl[s]["panels"]==n and ctrl[s]["f15"]==ctrl[s]["f16"]==0 for s in ["right","left"]),
                "unexpected live-engine wrist output")
    print("Offline checks passed. Clinical threshold not established.")


if __name__=="__main__":
    main()
