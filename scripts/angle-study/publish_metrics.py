"""Verify offline comparisons and create aggregate-only files. Never uploads artifacts."""
from common import *

def csvrows(name):
    with (root/(name+'.csv')).open(encoding='utf-8-sig') as f:
        return list(csv.DictReader(f))
def one(key,title,n,notes,measured,conservative,axis=False):
    rows=csvrows(measured)
    plain=read(root/(measured+'.json'))
    assert plain['model_hash']==read(dest/(measured.rsplit('-',1)[0]+'.json'))['hash']
    if conservative:
        candidate=csvrows(conservative)
        assert len(rows)==len(candidate)
        for r,c in zip(rows,candidate):
            assert (c['id'],c['v9'],c['reference'])==(r['sample'],r['v9'],r['target'])
            r['conservative']=c['prediction']
    rows=[r for r in rows if r['v9']]
    assert len({r['sample'] for r in rows})==len(rows)
    values=[]
    for r in rows:
        j=11 if axis else int(r['sample'].split('-')[-1])
        values.append((j,float(r['target']),float(r['v9']),float(r['new']),float(r['conservative'])))
    assert abs(stats([x[3]-x[1] for x in values])['maximum']-plain['paired']['maximum'])<1e-8
    if conservative:
        after=read(root/(conservative+'.json'))
        assert len(rows)==after['base']['n']==plain['base']['n']
    return group(key,title,n,notes,values)

def group(key,title,n,notes,values,projected=False):
    out={}
    assert n>=len(values)
    for k in [0,*sorted({v[0] for v in values})]:
        rows=[r for r in values if k==0 or r[0]==k]
        entries={}
        a=np.array([r[2] for r in rows])
        y=np.array([r[1] for r in rows])
        for j,name in ((2,'v9'),(3,'direct'),(4,'guard')):
            if any(r[j] is None for r in rows):continue
            z=np.array([r[j] for r in rows])
            m=compare(y,a,z,circular=projected)
            entries[name]=dict(**m['paired'],better=m['better'],worse=m['worse'],same=m['same'])
            assert sum(entries[name][k] for k in ('better','worse','same'))==len(rows)
        out[k]=entries
    return dict(key=key,title=title,attempts=n,observed=len(values),notes=notes,data=out)

def projected(prior):
    source='old' if prior else 'projection'
    r=csvrows('margin-'+source)
    if not prior:
        index={(u['name'],u['movement']):float(u['trial']) for u in csvrows('blind') if u['v9']}
    d=[(int(v['id']),float(v['reference']),float(v['v9']),None if prior else index[v['name'],v['id']],float(v['trial'])) for v in r]
    assert len(d)==read(root/f'margin-{source}.json')['base']['n']
    return group(source,('صور اليد السابقة · ٣١٠ صور' if prior else 'صور اليد الجديدة · ١٢٨ صورة'),
                 (310 if prior else 128)*14,'زوايا مفاصل اليد على مستوى الصورة فقط. يُحسب الخطأ على القوس الأقصر. اتجاه الكف منفصل عن هذه المجموعة.',d,True)

def main():
    # Each source is kept separate. No pooling non-equivalent targets.
    for spec in dest.glob('*.json'):load_model(spec.stem)
    assert len(list(dest.glob('*.json')))==9
    for name,lock in zip(('geometry','landmarkers','tracking'),(T/'angle9/release.lock').read_text().splitlines(),strict=True):
        assert digest('lib/'+name+'.ts').upper()==lock
    arm='زاوية حسّاسات الحركة بالنسبة إلى وضعية المعايرة. كانت تغطية الصورة الكاملة صفرًا. المقارنة هنا مع كاشف الموقع بعد قصّ منطقة الرسغ تجريبيًا من نقاط الجسم.'
    handnote='مرجع تتبّع بعلامات خارجية على اليد. المقارنة تشمل محاولات اليدين حسب توفر المرجع، وتعرض الزوايا التي أعطاها الكاشف نفسه.'
    g=[
        one('last','الأصابع · آخر مشارك جديد',1960,handnote,'hand-unseen','margin-user39'),
        one('lastArm','دوران الساعد · آخر مشاركين',144,arm,'proSup-mobile-confirmation','margin-rotationExtra',True),
        projected(False),projected(True),
        one('trial','الأصابع · أول اختبار مشترك',4350,'تشمل المقارنة ٢٢٥ حالة يد من التتبّع بالعلامات الخارجية و١٠٠ من القفاز المستشعر.','hand-test','margin-test'),
        one('second','الأصابع · جولة التحقق',5400,handnote+' وتتضمن هذه الجولة ١٢٠٠ محاولة بالقفاز لم يصدر لها قياس.','hand-confirmation','margin-confirmation'),
        one('extra','القفازات · مهمتان إضافيتان',2400,'قياسات من حساس القفاز لأربعة أصابع، مع استثناء الإبهام لاختلاف محاوره. صدرت كل القراءات المشتركة من مهمة واحدة.','hand-extra','margin-gloveExtra'),
        one('arm','دوران الساعد · الاختبار الأول',144,arm,'proSup-mobile-holdout','margin-rotation',True),
        one('wrist','اتجاه الرسغ · علامتا تتبّع',60,'اتجاه خط بين علامتين في إحداثيات المختبر. يعرض العمود الأخير قرار توافق الشبكات في هذه التجربة، ولا توجد معايرة مستقلة لصفر دوران الساعد.','axis-X08',None,True)]
    out=Path('docs')
    save(out/'Angle-Study-10.json',g)
    fields=['group','attempts','joint_id','method','n','below9','mean','median','p95','maximum','better','same','worse']
    with (out/'Angle-Study-10.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fields)
        w.writeheader()
        for b in g:
            for j,items in b['data'].items():
                for method,stats_ in items.items():
                    w.writerow(dict(group=b['key'],attempts=b['attempts'] if j==0 else '',joint_id=j,method=method,**stats_))
            print(b['key'],b['observed'],*(round(x['maximum'],2) for x in b['data'][0].values()),b['data'][0]['guard']['worse'])
    template=Path(__file__).with_name('review.html').read_text(encoding='utf-8')
    assert template.count('INSERT_DATA')==1
    (out/'Angle-Study-10.html').write_text(template.replace('INSERT_DATA',json.dumps(g,ensure_ascii=False,allow_nan=False)),encoding='utf8')

if __name__=='__main__':main()
