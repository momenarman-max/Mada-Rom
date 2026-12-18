"""Secondary candidate developed after the two COCO batches. Independent measurements per axis."""
import numpy as np
from trust17 import proposals
from arm16 import wrap,angles

def additional(d,base,info):
    large=proposals(d)[1]
    b=d["baseline"]
    v=angles(np.concatenate([d["pts"][:,8:],large],axis=1))
    diff=wrap(v-b[:,None])
    diff[...,1]=abs(v[...,1])-abs(b[:,None,1])
    median=np.median(diff,axis=1)
    support=diff*np.sign(median)[:,None,:]
    usable=(info["delta"]>0)&(b==base)&info["intact"][:,None]
    # Each of four estimates must move the angle in the same direction.
    extreme=(info["gap"]>36)&(support.min(1)>4.5)&(abs(median)>18)
    agreement=(support.min(1)>9)&(abs(median)>13.5)&(np.ptp(diff,axis=1)<9)
    very_close=agreement&(info["consistent"]<4.5)&(info["stable"]<4.5)&(info["delta"]>.25)
    def correct(mask):
        # Move only halfway to the median. Retain the original sign of elbow
        # flexion for internal storage, and compare absolute bend magnitudes.
        update=b+.5*median
        update[:,0]=wrap(update[:,0])
        update[:,1]=np.copysign(abs(b[:,1])+.5*median[:,1],b[:,1])
        return np.where(mask&usable,update,base)
    heading=agreement.copy()
    heading[:,1]=False
    return {"direction":correct(extreme),"heading_vote":correct(extreme|heading),
            "precise_vote":correct(extreme|very_close),
            "four_votes":correct(extreme|agreement)}
