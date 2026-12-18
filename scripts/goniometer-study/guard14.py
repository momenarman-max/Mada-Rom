"""Fixed candidates for the skin-mask proxy. Neither receives scores or labels."""
import numpy as np


def studio_update(base,previous,studio,general,trained):
    center=np.median(studio,axis=1,keepdims=True)
    prior_delta=center-base
    direction=np.median(general,axis=1,keepdims=True)-base
    # Test a two-degree envelope when the preceding studio estimates agree.
    compatible=(np.isfinite(base).all(1,keepdims=True)&(np.ptp(studio,axis=1,keepdims=True)<2)
                &(abs(prior_delta)>2.5)&(direction*prior_delta>0))
    adjusted=np.where(compatible,base+.85*prior_delta,previous)
    # Additional cross-fitted studio network for highly discrepant views.
    votes=trained[:,1:4]
    correction=np.median(votes,axis=1,keepdims=True)-previous
    trust=(np.ptp(votes,axis=1,keepdims=True)<2)&(abs(correction)>9)
    # No stacked corrections. Keep the earlier branch when it changed a reading.
    return np.where(trust&~compatible,previous+.85*correction,adjusted)


def background_update(old,context):
    votes=context[:,2:5]
    correction=np.median(votes,axis=1,keepdims=True)-old
    trust=(np.ptp(votes,axis=1,keepdims=True)<3)&(abs(correction)>12)
    return np.where(trust,old+.85*correction,old)


def ambiguity(context_map,shade_map,valid):
    """Non-diagnostic flag for a broad secondary skin region near the arm.
    This must not suppress an angle from the paired error calculations.
    """
    def breadth(prob,threshold):
        return ((prob>threshold)&valid).sum(axis=2)/100
    broad=breadth(shade_map,.50)
    compact=breadth(context_map,.80)
    at_side=(((shade_map[:,:,:15]>.50)&valid[:,:,:15]).any(2) |
             ((shade_map[:,:,-15:]>.50)&valid[:,:,-15:]).any(2))
    discordant=(broad>=1.65)&(broad-compact>.45)&at_side
    return discordant.sum(1)>=5
