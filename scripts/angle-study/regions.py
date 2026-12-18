"""Auxiliary research condition with wrist tracking supplied. Never a phone input."""
import math
import numpy as np
from PIL import Image
from common import read,save,root

def project(camera,p):
    assert camera['DistortionModel']=='FishEye62'
    x,y,z=p[:3]
    radius=math.hypot(x,y)
    theta=math.atan2(radius,z)
    rho=theta*(1+sum(camera['k'+str(k)]*theta**(2*k) for k in range(1,7)))
    u=x*rho/max(1e-8,radius)
    v=y*rho/max(1e-8,radius)
    t=2*(u*camera['p1']+v*camera['p2'])
    return np.array([camera['cx']+camera['fx']*(u*(1+t)+rho**2*camera['p1']),
                     camera['cy']+camera['fy']*(v*(1+t)+rho**2*camera['p2'])])

def regions(person):
    m=read(root/f'u{person}.json')
    meta=read(root/f'u{person}-manifest.json')
    for row in meta:
        k=row['frame']
        ci=row['camera']
        hand=int(row['side']=='right')
        tr=np.linalg.inv(m['camera_to_world_transforms'][k][ci])@m['wrist_transforms'][k][hand]
        cam=m['cameras'][ci]
        # Constant offset and constant physical field of view. No label or pose angles.
        palm=tr@np.array([78,0,0,1])
        x,y=project(cam,palm)
        size=np.clip(cam['fx']*286/np.linalg.norm(palm[:3]),75,460)
        path='regions/'+row['name']+'.png'
        with Image.open(root/row['file']) as image:
            crop=image.crop((round(x-size/2),round(y-size/2),round(x+size/2),round(y+size/2)))
            crop.resize((224,224),Image.Resampling.BILINEAR).save(root/path,compress_level=1)
        row['file']=path
        row['w']=row['h']=224
    save(root/f'u{person}-roi.json',meta)
    print('regions',person,len(meta),flush=True)
if __name__=='__main__':
    (root/'regions').mkdir(exist_ok=True)
    for group in read(root/'plan.json').values():
        for person in group:regions(person)
