"""Evaluate auxiliary, tracked-crop models. Images are distinct between stages."""
import sys
from PIL import Image
import glove
from common import *
from learn import fit,predict,report
plan=read(root/'plan.json')
ids=list(map(str,range(17,45,2)))
def images(split,scoring):
    feats=[];angles=[];names=[];baseline=[];sha=[]
    for who in plan[split]:
        refs=read(root/f'u{who}-roi.json')
        if scoring:
            v9=read(root/f'u{who}-paired.json')
            assert len(refs)==len(v9)
        for i,r in enumerate(refs):
            p=root/r['file']
            with Image.open(p) as img:feats.append(glove.feature(img,r['side']))
            sha.append(digest(p))
            angles.append([r['expected'][k] for k in ids])
            names.append(r['name'])
            if scoring:
                assert v9[i]['name']==r['name'] and v9[i]['expected']==r['expected']
                baseline.append([v9[i]['angles'][k] for k in ids])
    return np.array(feats),np.array(angles),np.array(baseline,float),names,sha,0
def run(which,split):
    loader=glove.load if which=='gloveNN' else images
    if split=='train':
        x,y,_,_,s1,_=loader('train',False)
        a,b,_,_,s2,_=loader('val' if which=='gloveNN' else 'validation',False)
        assert not set(s1)&set(s2)
        return fit(which,x,y,a,b,development_hashes=sorted(set(s1+s2)))
    spec,m=load_model(which)
    x,y,base,names,sha,bad=loader(split,True)
    assert not set(spec['development_hashes'])&set(sha)
    assert not bad
    return report(which,split,names,glove.keys if which=='gloveNN' else ids,
                  y,base,predict(x,m),m['radius'])
if __name__=='__main__':
    for extra in ['extra1','extra2']:glove.groups[extra]=[extra]
    for s in sys.argv[2:]:run(sys.argv[1],s)
