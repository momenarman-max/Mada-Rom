"""Geometry alternatives for foreshortened and small projections. All angles in degrees."""
import numpy as np
from arm16 import wrap,angles,errors

def movement(q,old):
    d=wrap(q-old)
    d[...,1]=abs(q[...,1])-abs(old[...,1])
    return d

def change(old,offset,mask):
    value=old+offset
    value[:,0]=wrap(value[:,0])
    value[:,1]=np.copysign(np.clip(abs(old[:,1])+offset[:,1],0,180),old[:,1])
    return np.where(mask&np.isfinite(value)&np.isfinite(old),value,old)

def eligible(d):
    p=np.concatenate([d["pts"],d["large"]],axis=1)
    usable=np.isfinite(p).all((2,3))&(p[...,2].min(2)>=.35)
    disagreement=np.where(usable[...,None],errors(angles(p),d["previous"][:,None]),0.)
    return disagreement.max((1,2))>=18

def reflection(d,mode):
    old=d["previous"]
    pts=d["pts"][:,:4].reshape(len(old),2,2,3,3)
    length=np.linalg.norm(np.diff(pts[...,:2],axis=3),axis=-1)
    conf=pts[...,2].min(-1)
    short=np.median(length[...,1],axis=(1,2))<.5*np.median(length[...,0],axis=(1,2))
    diff=movement(angles(pts),old[:,None,None])
    result=old.copy()
    for a,b in ((0,1),(1,0)):
        prefer=((conf[:,:,a]>conf[:,:,b])&(length[:,:,a,1]>length[:,:,b,1])).all(1)
        first=diff[:,:,a]
        second=diff[:,:,b]
        med=np.median(first,axis=1)
        sign=np.sign(med)[:,None]
        aligned=((first*sign>9)&(second*sign<0)).all(1)
        mask=(prefer&short&eligible(d))[:,None]&aligned
        if mode=="capped":
            offset=np.clip(.5*med,-9,9)
        elif mode=="average":
            offset=med
        else:
            # Only trust a complete reflection when both axes disagree.
            # Select the chain with greater projected length to reduce
            # sensitivity to a fixed landmark displacement.
            longest=np.argmax(length[:,:,a,:].sum(2),axis=1)
            single=first[np.arange(len(old)),longest]
            offset=np.where(aligned.all(1)[:,None],single,np.clip(.5*med,-9,9))
        result=np.where(mask,change(old,offset,mask),result)
    return result

def resolution(d):
    old=d["previous"]
    p=np.concatenate([d["pts"][:,8:],d["large"]],axis=1)
    lengths=np.linalg.norm(np.diff(p[...,:2],axis=-2),axis=-1)
    inside=((p[...,:2]>0)&(p[...,:2]<d["sizes"][:,None,None,:])).all((2,3))
    safe=inside&(lengths.min(2)>=np.maximum(6,.018*d["sizes"].min(1))[:,None])&(p[...,2].min(2)>=.35)
    small=np.sum(np.arcsin(np.minimum(4/np.maximum(lengths,1e-6),1)),axis=-1)>=np.pi/20
    corrections=movement(angles(p),old[:,None])
    median=np.median(corrections,axis=1)
    same=(corrections*np.sign(median)[:,None]>9).all(1)
    robust=np.median(abs(corrections-median[:,None]),axis=1)<4.5
    across=abs(corrections[:,:2].mean(1)-corrections[:,2:].mean(1))<4.5
    mask=(eligible(d)&safe.all(1)&small.all(1))[:,None]&same&robust&across
    weak=d["pts"][:,:4,:,2].min((1,2))<.8
    agree=movement(angles(d["pts"][:,:4]),old[:,None])*np.sign(median)[:,None]
    extra=(agree>9).sum(1)>=2
    # Weak original detection *and* support from both orientations of a second detector.
    supported=(agree[:,2:4,0]>9).all(1)&weak&mask[:,0]
    cautious=mask.copy()
    cautious[:,1]&=extra[:,1]
    move=np.clip(.5*median,-9,9)
    full=np.where(supported,median[:,0],move[:,0])
    shift=np.column_stack([full,move[:,1]])
    corroborated=(corrections[...,1]*np.sign(median[:,1,None])>0).all(1)
    mask2=cautious.copy()
    mask2[:,1]|=supported&corroborated
    shift[supported&corroborated,1]=median[supported&corroborated,1]
    simple=mask.copy()
    simple[:,1]=False
    return dict(broad=change(old,move,mask),heading=change(old,move,simple),
                conservative=change(old,move,cautious),dual=change(old,shift,mask2))

def candidates(d):
    old=d["previous"]
    long=reflection(d,"longest")
    out={"reflection":reflection(d,"capped"),"average":reflection(d,"average"),"longest":long}
    for k,v in resolution(d).items():
        out[k]=np.where(long==old,v,np.where((v==old)|(v==long),long,old))
    # Compare strict and broader alternatives for a well-resolved forearm.
    # The heading must agree across views or show an aligned correction.
    p=np.concatenate([d["pts"][:,8:],d["large"]],axis=1)
    diff=movement(angles(p),old[:,None])
    correction=np.median(diff[:,2:],axis=1)
    follow=diff*np.sign(correction)[:,None]
    quality=(p[:,:,1:,2].min((1,2))>.65)&(p[:,:,0,2].min(1)>.35)
    reliable=(follow[:,2:,1].min(1)>9)&(np.ptp(follow[:,2:,1],axis=1)<13.5)
    support=(follow[:,:2,1].min(1)>0)|(np.median(follow[:,:2,0],axis=1)>9)
    close=np.max(abs(diff[:,:,0]),axis=1)<13.5
    align=(follow[:,:,0].min(1)>0)&(np.max(abs(diff[:,:,0]),axis=1)<18)
    for name,match in (("high",close|align),("aligned",align),("tight",align&(abs(correction[:,1])>13.5))):
        mask=reliable&quality&support&match&(old[:,1]==out["dual"][:,1])
        out[name]=change(out["dual"],np.column_stack([np.zeros(len(p)),correction[:,1]*.5]),
                         np.column_stack([np.zeros(len(p),bool),mask]))
    return out
