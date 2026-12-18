"""Retain all negative controls. The deployment cannot be changed by this script."""
import csv,json
import numpy as np
from wrist import ROOT, require, checksum, references, FRAMES
from robustness import OTHER
from boundary import DEST,ANCHORS
from panel_check import SOURCE


def rows(file):
    with file.open(encoding="utf-8-sig",newline="") as f:
        return list(csv.DictReader(f))


def panels():
    output=[]
    for tag, predicted_hash, ref_hash in [
        ("","65348260337aef35a32b3f45e4a20ddf9195bd4a9fc6d1567b524d53d5b2f159",
            "5DD74E36B1D81CB975014E521C27493EB67C0CF7417ADAEB718020A0639DBDAA"),
        ("2","18f9a6996b0cc9ed11afd238f645cbca541a2e5eda61ffebe59b1de2dfa27e3b",
            "A2452DCE2957D184A622C6B810B9AC81951D6F8AA9B7BDB192AB71608145A074")]:
        pred = DEST/f"panel_predictions{tag}.csv"
        ref = SOURCE/f"reference{tag}.csv"
        require(checksum(pred)==predicted_hash and checksum(ref).upper()==ref_hash, "input changed")
        values = {r["panel"]:r for r in rows(ref)}
        require(len(values)==len(rows(pred))==5, "missing panel")
        for item in rows(pred):
            target = values.pop(item["panel"])
            gap = abs(float(target["angle"])-float(item["median"]))
            sensitivity = float(target["uncertainty"])
            output.append(dict(panel=item["panel"], difference=gap, projection_sensitivity=sensitivity,
                               upper_sensitivity=gap+sensitivity))
        require(len(values)==0, "unmatched panel")
    print("guided panels",len(output),"ge9",sum(r["difference"]>=9 for r in output),
          "max",max(r["difference"] for r in output))
    with (ROOT/"docs/Panels-12.csv").open("w",encoding="utf-8-sig",newline="") as handle:
        writer=csv.DictWriter(handle,fieldnames=list(output[0]))
        writer.writeheader()
        writer.writerows(output)


def main():
    panels()
    b = rows(ROOT/"docs/Boundary-12.csv")
    with np.load(DEST/"paired.npz",allow_pickle=False) as f:
        require(np.array_equal(f["frame"],FRAMES),"missing frames")
        target=references()[3:-3][OTHER]
        now=abs(f["predictions"][:,OTHER]-target)
        old=abs(f["v11"][:,OTHER]-target)
        require(old.shape==now.shape==(17,180), "wrong count")
        require(np.isfinite(now+old).all() and (now<9).all() and (now<=old+1e-9).all(),"fixed-mask regression")
        require((now<old-1e-9).sum()==199 and (now[ANCHORS]<old[ANCHORS]-1e-9).sum()==22,"paired changes")
        for row in b:
            if row["scope"]=="fixed":
                i=int(row["setting"])-14
                require(np.isclose(now[i].max(),float(row["maximum"])),"max discrepancy")
    for phase in ("display_shift","all_anchors_shifted"):
        require(any(int(r["ge9"])>0 for r in b if r["scope"]==phase),"lost stress cases")
    corrected=[r for r in b if r["scope"]=="blue_bias_after_calibration"]
    require(len(corrected)==8 and all(int(r["ge9"])==int(r["worse"])==0 for r in corrected),"color control")
    for k in ("hgr2b","hgr2a","hgr1"):
        with np.load(DEST/f"{k}_evaluated.npz",allow_pickle=False) as f:
            old=f["angles"][:,1:]
            new=f["proposed"]
            y=f["angles"][:,:1]
            require(np.array_equal(np.isfinite(old),np.isfinite(new)), "coverage drift")
            valid=np.isfinite(old+y)
            require(np.all(abs(new-y)[valid]<=abs(old-y)[valid]+1e-9),"mask proxy regression")
            print(k,len(y),valid.any(1).sum(),valid.sum(),"remaining >=9",int((abs(new-y)>=9).sum()))
    release=(ROOT/".tools/angle9/release.lock").read_text(encoding="utf-8-sig").splitlines()
    require(release==[checksum(ROOT/"lib"/f"{f}.ts").upper() for f in ("geometry","landmarkers","tracking")],
            "release lock mismatch")
    v9=ROOT/".tools/proxy12"
    p=json.loads((v9/"panels.json").read_text(encoding="utf-8-sig"))["summary"]
    require(all(p[k]["panels"]==10 and p[k]["f15"]==p[k]["f16"]==0 for k in ["right","left"]),
            "unexpected panel results")
    s=json.loads((v9/"summary.json").read_text(encoding="utf-8-sig"))["both"]
    require(s["attempts"]==39 and s["returned"]==14 and s["missing"]==25, "lost attempts")
    print("Completed retrospective checks. No clinical release.")


if __name__=="__main__":
    main()
