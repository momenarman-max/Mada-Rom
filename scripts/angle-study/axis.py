"""Exploratory lab wrist azimuth benchmark. Not a clinical forearm rotation label."""
from common import *
from learn import fit,predict,report
def vectors(group):
    d=read(T/'forearm10'/(group+'.json'))
    assert len(d)==60
    X=[];Y=[];B=[];names=[]
    for q in d:
        a=q['raw']['a11']
        if a is None:continue
        h=q['raw']['hand']
        hands=[p for p,t in zip(h['landmarks'],h['handedness']) if t[0]['categoryName']=='Right' and t[0]['score']>=.72]
        assert len(hands)==1
        p=np.array([[r['x'],.9*r['y'],r['z']] for r in hands[0]])
        p-=p[0].copy()
        unit=lambda x:x/max(np.linalg.norm(x),1.e-9)
        palm=unit(p[9])
        axis=unit(p[5]-p[17])
        X.append(np.r_[np.cos(np.radians(a)),np.sin(np.radians(a)),palm,axis,unit(np.cross(palm,axis)),unit(p[4]),np.linalg.norm(p[5]-p[17])/np.linalg.norm(p[9])])
        Y.append([q['azimuth']])
        B.append([a])
        names.append(q['name'])
    return np.array(X),np.array(Y),np.array(B),names
if __name__=='__main__':
    x,y,*_=vectors('X01')
    a,b,*_=vectors('X05')
    fit('axis',x,y,a,b,development_people=['X01','X05'])
    spec,m=load_model('axis')
    x,y,base,names=vectors('X08')
    report('axis','X08',names,['azimuth'],y,base,predict(x,m),m['radius'])
