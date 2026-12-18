"""Reproduce the guided wrist study without importing the larger experimental suite.
All human cues are in image coordinates. Device labels are read only for scoring.
The v12 photo estimates, source rights and analysis caveats are in the reports.
"""
import csv
import math
from collections import defaultdict

import cv2
import numpy as np
import panel_check
import panels_extra
from hand_edges import WORK, index, ZipFile, ElementTree
from wrist import ROOT, checksum, require

DIR = ROOT/".tools/panel13"


def widths(mask,center,normal,across,width,distances):
    points = center + distances[:,None,None]*normal*width + np.arange(-1.25,1.26,.01)[None,:,None]*width*across
    col,row=np.rint(points).astype(int).transpose(2,0,1)
    if (row<0).any() or (row>=mask.shape[0]).any() or (col<0).any() or (col>=mask.shape[1]).any():
        return
    z=mask[row,col].astype(np.int8)
    if not z[:,125].all():return
    left=np.argmax(1-z[:,125::-1],axis=1)
    right=np.argmax(1-z[:,125:],axis=1)
    if not np.all((left>0)&(right>0)):return
    return width*.01*(right+left-1),width*.005*(right-left)
    
def ratio(mask,ann):
    required=('WristThumb','WristPinky','Fingertip','Knuckle2','Knuckle3')
    if not all(x in ann for x in required):return
    a,b,tip,pip,dip=[ann[x] for x in required]
    center=.5*(a+b)
    length=np.linalg.norm(tip-center)
    width=np.linalg.norm(a-b)
    if width<8: return
    hand=(tip-center)/length
    if hand[1]>-.7:return
    # Extended middle digit pointing along the hand.
    if min((np.dot(d,hand)/max(np.linalg.norm(d),1e-7))for d in (pip-center,dip-pip,tip-dip))<.94:return
    # At this stage, only use comparatively neutral hands with an approximately
    # aligned visible forearm for a reference wrist-width scale.
    across=np.array([-hand[1],hand[0]])
    d=np.linspace(.6,1.4,17)
    data=widths(mask,center,-hand,across,width,d)
    if not data:return
    w,shift=data
    axis=np.median(np.degrees(np.arctan2(shift,width*d)))
    if abs(axis)>15:return
    return [length/width,length/np.median(w),length/np.median(w[:5]),length/np.median(w[-5:])]

def dataset(group):
    res=defaultdict(list)
    with ZipFile(WORK/f'{group}_feature_pts.zip') as a, ZipFile(WORK/f'{group}_skin.zip') as b:
        bindex=index(b)
        for k,v in index(a).items():
            ann={r.get('type'):np.array([float(r.get('x')),float(r.get('y'))]) for r in ElementTree.fromstring(a.read(v)).iter('FeaturePoint') if r.get('category') in ['Wrist','MiddleFinger']}
            mask=cv2.imdecode(np.frombuffer(b.read(bindex[k]),np.uint8),cv2.IMREAD_GRAYSCALE)<128
            r=ratio(mask,ann)
            if r:res[k.split('_')[-2]].append(r)
    return res


def fit():
    d=dataset('hgr2b')
    sample=np.array([np.median(x,axis=0)for x in d.values()])
    # Subject-level near-wrist scale, not all-image average so that more
    # examples from one subject cannot outweigh the others.
    lower,median,upper=np.quantile(sample[:,2],[.10,.50,.90])
    return dict(source='HGR2B',participants=len(d),gestures=sum(map(len,d.values())),lower=lower,median=median,upper=upper)


def panels():
    for panel,seeds in panel_check.SEEDS.items():
        name,sha=panel_check.PHOTOS[panel.split('-')[0]]
        yield panel,panel_check.SOURCE/name,sha,seeds
    for panel,(name,*seeds) in panels_extra.SEEDS.items():
        yield panel,panel_check.SOURCE/name,panels_extra.PHOTOS[name],seeds

def upright(path,sha,seeds):
    require(checksum(path)==sha.lower(),'unexpected image')
    image=cv2.imdecode(np.frombuffer(path.read_bytes(),np.uint8),cv2.IMREAD_COLOR)
    if seeds[0][0]>seeds[1][0]:
        h,w=image.shape[:2]
        x,y=seeds[3]
        seeds=[*((h-1-r,w-1-b,w-1-a) for r,a,b in seeds[:2]),h-1-seeds[2],(w-1-x,h-1-y)]
        image=image[::-1,::-1]
    require(seeds[3][1]<seeds[2]<seeds[0][0]<seeds[1][0],"bad orientation")
    return image,seeds


def bands(im,seed,r):
    y,x0,x1=seed
    pair=[]
    for row in range(y-7,y+8):
        edges=[]
        for x in (x0,x1):
            patch=im[row-1:row+2,x-r-2:x+r+3].mean(0)
            gradient=np.linalg.norm(patch[4:]-patch[:-4],axis=1)
            edges.append(np.argmax(gradient)+x-r)
        pair.append([row,*edges])
    return np.array(pair)
def aspect(im,seeds,r):
    a,b,h,tip=seeds
    l,r2=bands(im,a,r),bands(im,b,r)
    edge=np.vstack([l,r2])
    cent=edge[:,1:].mean(1)
    delta=(r2[:,None,1:].mean(2)-l[None,:,1:].mean(2))/(r2[:,None,0]-l[None,:,0])
    s=float(np.median(delta))
    wx=np.median(cent+(h-edge[:,0])*s)
    length=np.linalg.norm(np.array(tip)-[wx,h])
    widths=np.array([np.median(band[:,2]-band[:,1])/np.hypot(s,1)for band in (l,r2)])
    lengths=np.array([np.median(band[:,0])-h for band in (l,r2)])*np.hypot(s,1)
    ww=np.interp(np.mean(widths),lengths,widths)
    return [length/widths[0],length/ww,length/np.mean(widths),length/widths[1],length,wx]


def distal_chord(image,tip,pivot,width):
    # Collect 11 strips over the distal end of the fingertip. Longer chords can
    # bridge to an examiner's hand, a known failure in this development set.
    vec=np.asarray(tip)-pivot
    length=np.linalg.norm(vec)
    u=vec/length
    v=np.array([-u[1],u[0]])
    depth=np.linspace(.05,.15,11)
    span=np.linspace(-1.1,1.1,221)
    loc=np.asarray(tip)+width*(-depth[:,None,None]*u+span[None,:,None]*v)
    col,row=np.rint(loc).astype(int).transpose(2,0,1)
    h,w=image.shape[:2]
    valid=(col>=0)&(row>=0)&(col<w)&(row<h)
    b,g,r=image[row.clip(0,h-1),col.clip(0,w-1)].astype(np.int32).transpose(2,0,1)
    skin=(r>g+7)&(r>b+12)&(r>55)&valid
    # Find the contiguous region that includes the original hand ray. Do not
    # count detached skin islands or borrow the far edge of a clipped strip.
    left=110-np.argmax(~skin[:,110::-1],axis=1)
    right=110+np.argmax(~skin[:,110:],axis=1)
    chord=span[right]-span[left]
    midpoint=(span[left]+span[right])/2
    ok=(left<110)&(right>110)&(chord>=.35)&(chord<=1.2)
    ok &= valid[np.arange(len(depth)),left]&valid[np.arange(len(depth)),right]
    bias=midpoint*width
    shift=np.degrees(np.arctan2(bias,length-depth*width))
    if ok.sum()<.75*len(depth):return 0.
    consensus=ok&(np.sign(midpoint)==np.sign(np.median(midpoint[ok])))&(abs(midpoint)>.10)
    if consensus.sum()<.75*len(depth):return 0.
    return float(np.median(shift[ok]))

def infer(image,seeds,fit):
    rad=(6,10,14)
    raw=np.array([panel_check.estimate(image,seeds,r) for r in rad])
    base=float(np.median(raw))
    a=np.array([aspect(image,seeds,r) for r in rad])
    length=float(np.median(a[:,4]))
    ratio=float(np.median(a[:,0]))
    width=length/ratio
    # Foreshortening hypothesis. Transverse displacement scales similarly to
    # wrist breadth. Correct the projected angular component only if the
    # hand-to-forearm breadth ratio is outside the learned central envelope.
    target=np.clip(ratio,fit['lower'],fit['upper'])
    sine=np.sin(np.radians(base))*ratio/target
    scale=0.
    if abs(sine)<1. and abs(base)<90:
        shifted=np.degrees(np.arcsin(sine))-base
        limit=max(np.ptp(raw),np.degrees(np.arctan2(.2*width,length)))
        if abs(shifted)>limit: scale=float(shifted)
    pivot=np.array([np.median(a[:,5]),seeds[2]])
    delta=distal_chord(image,seeds[3],pivot,width)
    # Two interacting issues make these photographs ambiguous. Keep baseline
    # when both effects are present rather than stack two uncertain corrections.
    correction=0. if delta and scale else delta+scale
    return dict(base=base,length_to_width=ratio,scale=scale,chord=delta,candidate=base+correction)


SOURCE = DIR.parent/'source13'
def bmc_cases():
    yield 'bmc-1',SOURCE/'bmc2-0.jpg','8E6D7A2BA18758CBC164079B3E702BC24CA58BECAD902C1F0ADBF985C1C10252',((305,193,271),(516,178,306),270,(233,55))
    yield 'bmc-2',SOURCE/'bmc2-1.jpg','CA33BD867EC2B048009643942B81552D6742CB85D37039B6D7FACF16A111087A',((307,214,292),(515,187,309),271,(388,115))


PHOTO=DIR.parent/'source13'/'40001_2020_470_Fig5_HTML.jpg'
SHA='5BF8FBC082C6CA8F92D021A78C7726226F7128436B9E2E5BB4A452684976ABD0'
def cases():
    # Thumb inward and dorsal surfaces visible. Left in image prespecified
    # as index case, right only a secondary reading without verified linkage.
    yield 'jia-D-left',PHOTO,SHA,((1448,1084,1314),(1530,1069,1296),1410,(1045,899))
    yield 'jia-D-right',PHOTO,SHA,((1442,1549,1757),(1529,1557,1777),1404,(1800,916))


def read(path):
    with path.open(encoding="utf-8-sig",newline="") as stream:
        return list(csv.DictReader(stream))


def main():
    cv2.setNumThreads(1)
    prior=fit()
    require(prior["participants"]==17 and prior["gestures"]==126,"incomplete anthropometry")
    predictions={}
    for name,path,digest,seeds in [*panels(),*bmc_cases(),*cases()]:
        image,cues=upright(path,digest,seeds)
        predictions[name]=infer(image,cues,prior)
    # Check exact replay of the separately frozen trial before joining references.
    for data in ["old","bmc","jia"]:
        for row in read(DIR/f"{data}.csv"):
            for key in ["base","candidate"]:
                require(abs(float(row[key])-predictions[row["panel"]][key])<1e-8,"replay mismatch")
    refs={r["panel"]:r for p in [panel_check.SOURCE/"reference.csv",
          panel_check.SOURCE/"reference2.csv",SOURCE/"reference.csv",SOURCE/"reference3.csv"] for r in read(p)}
    rows=[]
    for panel in [*[k for k,_,_,_ in panels()],"bmc-1","bmc-2","aptis-C","aptis-D","jia-C","jia-D"]:
        group="development" if len(rows)<10 else "new"
        status="dial_projection"
        if panel=="jia-D":
            status="clinical_caption_side_inferred"
        if panel in ("aptis-C","aptis-D","jia-C"):
            rows.append(dict(panel=panel,group=group,status="missing"))
            continue
        projection=predictions["jia-D-left" if panel=="jia-D" else panel]
        target=float(refs[panel]["angle"])
        before,after=(abs(projection[key]-target) for key in ("base","candidate"))
        rows.append(dict(panel=panel,group=group,status=status,previous_error=before,error=after,
                         reference_sensitivity=refs[panel].get("uncertainty","")))
    require(len(rows)==16 and sum(r["status"]=="missing" for r in rows)==3,"lost panel")
    with (ROOT/"docs/Panels-13.csv").open("w",newline="",encoding="utf-8-sig") as f:
        out=csv.DictWriter(f,fieldnames=list(rows[0]))
        out.writeheader()
        out.writerows(rows)
    print("panel calibration",prior)
    for label in ["development","new"]:
        a=[r for r in rows if r["group"]==label and r["status"]!="missing"]
        require(all(r["error"]<=r["previous_error"]+1e-9 for r in a),"regression")
        print(label,len(a),"improved",sum(r["error"]<r["previous_error"]-1e-9 for r in a))


if __name__=="__main__":
    main()
