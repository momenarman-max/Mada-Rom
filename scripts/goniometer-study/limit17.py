import numpy as np


def limit_bend(d,proposed):
    """After Ex2 discovery. Limit moderate adjustments where the direction is unchanged."""
    b=d["baseline"]
    same_heading=(b[:,0]==proposed[:,0])
    change=abs(proposed[:,1])-abs(b[:,1])
    moderate=same_heading&(abs(change)>9)&(abs(change)<27)
    out=proposed.copy()
    out[moderate,1]=np.copysign(abs(b[moderate,1])+np.sign(change[moderate])*9,b[moderate,1])
    return out
