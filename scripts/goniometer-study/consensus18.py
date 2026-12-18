"""Independent transformed votes for disputed, visible projected limbs."""
import numpy as np
from project18 import movement,eligible,change,candidates,angles
from spatial18 import DB

def votes(tag,d):
    path="augmented.npz" if tag=="history" else tag+"-augmented.npz"
    with np.load(DB/"review18"/path,allow_pickle=False) as f:
        aug=f["candidates"]
        np.testing.assert_equal(f["selected"],eligible(d))
    return aug.reshape(len(aug),8,3,3)


def extra(d,aug):
    b=d["previous"]
    z=candidates(d)["dual"]
    l=np.linalg.norm(np.diff(aug[...,:2],axis=-2),axis=-1)
    inside=((aug[...,:2]>0)&(aug[...,:2]<d["sizes"][:,None,None,:])).all((2,3))
    usable=inside&(l.min(2)>=np.maximum(6,.018*d["sizes"].min(1))[:,None])&(aug[...,2].min(2)>=.35)
    diff=movement(angles(aug),b[:,None])
    median=np.ma.median(np.ma.masked_invalid(np.where(usable[...,None],diff,np.nan)),axis=1).filled(0)
    aligned=diff*np.sign(median[:,None])
    # Six agreements require support from multiple orientations and at least 3 crops.
    big=((aligned>9)&usable[...,None]).sum(1)>=6
    shift=np.where(big,median,0)
    def apply(mask,factor):
        return change(z,factor*shift,mask&(z==b))
    heading=big.copy()
    heading[:,1]=False
    major=big&(abs(median)>18)
    extreme=big&(abs(median)>27)
    second=movement(angles(d["large"]),b[:,None])
    supported=(second*np.sign(median[:,None])>9).all(1)
    clear=(d["large"][...,2].min((1,2))>.65)[:,None]
    return {"aug_heading":apply(heading,.5),"aug_all":apply(big,.5),"aug_major":apply(major,.5),
            "aug_extreme":apply(extreme,.5),
            "aug_support":apply(major&supported,.5),
            "aug_clear":apply((major&supported&clear)|extreme,.5)}
