"""Compare paired, projected angles without rounding or dropping failed detections.

Requires private local research fixtures and the archived v8 runs. This file
does not read patient data, launch a browser, or fetch any images.
"""
import argparse
import csv
import hashlib
import json
import math
import statistics
from pathlib import Path

root = Path(".tools")
out = root / "angle9"
old = root / "validation8"
new = root / "new9"
panels = [
    ("body", "old", 70, 594),
    ("hand", "old", 128, 1920),
    ("body", "development", 11, 102),
    ("hand", "development", 72, 1080),
    ("body", "check", 11, 72),
    ("hand", "check", 40, 600),
    ("body", "final", 11, 90),
    ("hand", "final", 40, 600),
    ("hand", "extra", 30, 450),
]
read = lambda p: json.loads(p.read_bytes())
def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def previous(domain, split):
    if split != 'old':
        return read(out / f'{domain}-{split}-v8.json')
    table = []
    if domain == 'hand':
        for panel in ('audit','development','final'):
            table.extend(read(old / f'hand-selected-{panel}-v8.json'))
    else:
        for panel in ('development','check','final'):
            table.extend(read(old / f'body-{panel}-v8.json'))
    return table

def manifest(domain, split):
    if split != 'old':
        return read(new / f'{domain}-{split}.json')
    if domain == 'body':
        return read(old / 'plan.json')
    return [r for k in ('audit','development','holdout')
            for r in read(root / 'handdata8' / f'{k}.json')]

def summarize(rows):
    issued = [r for r in rows if r['v9_angle'] is not None]
    flagged = [r for r in issued if r['short_projection'] or r['check_landmarks']]
    missed = [r['v9_error'] for r in issued if not (r['short_projection'] or r['check_landmarks'])
              and r['v9_error'] >= 9]
    result = dict(attempts=len(rows), valid=len(issued),
                  flagged=len(flagged),
                  flagged_at_least9=sum(r['v9_error'] >= 9 for r in flagged),
                  unflagged_at_least9=len(missed),
                  worst_unflagged=max(missed,default=None),
                  improved=sum(r['change']=='better' for r in rows),
                  worse=sum(r['change']=='worse' for r in rows),
                  lost=sum(r['change']=='lost' for r in rows),
                  added=sum(r['change']=='added' for r in rows))
    for v in ('v8','v9'):
        errors = sorted(r[v+'_error'] for r in rows if r[v+'_error'] is not None)
        if not errors:
            continue
        result[v] = dict(mean=round(statistics.mean(errors),4),
                         median=round(statistics.median(errors),4),
                         maximum=round(max(errors),4),
                         below9=sum(e < 9 for e in errors),
                         p95=round(errors[math.ceil(.95*len(errors))-1],4))
    return result

def key(row):
    return str(row['name']), row['model'], row['side'], int(row['id'])

def verify(row):
    if row['angle'] is None:
        assert row['error'] is None
        return
    delta = math.radians(row['angle'] - row['expected'])
    gap = abs(math.degrees(math.atan2(math.sin(delta), math.cos(delta))))
    assert math.isfinite(gap) and abs(gap-row['error']) < 1e-9

def compare():
    results = []
    photos = {digest(root / f'{name}.jpg') for name in
              ('fist','pose','victory','thumb_up','pointing_up')}
    for domain,split,count,attempts in panels:
        items = manifest(domain,split)
        assert len(items) == count
        expected = set()
        for item in items:
            path = Path(item['file']) if 'file' in item else old / item['name']
            hashed = digest(path)
            assert hashed not in photos and item.get('sha256',hashed)==hashed
            photos.add(hashed)
            hand = domain == 'hand'
            for mode in (['Hand'] if hand else ['Full','Heavy']):
                for side in ([item['side']] if hand else item['arms']):
                    for move in ([11,17,19,21,23,25,27,29,31,33,35,37,39,41,43] if hand else [3,5,9]):
                        expected.add((str(item['id']),mode,side,move))
        before = previous(domain,split)
        latest = read(out / f'{domain}-{split}-v9.json')
        lookup = {key(x):x for x in latest}
        assert len(expected)==len(lookup)==len(before)==len(latest)==attempts
        for a in before:
            k = key(a)
            expected.remove(k)
            b = lookup[k]
            verify(a)
            verify(b)
            assert a['expected']==b['expected'], k
            x,y = a['error'], b['error']
            if x is None:
                change='missing_both' if y is None else 'added'
            elif y is None:
                change='lost'
            else:
                change='better' if y<x else ('worse' if y>x else 'same')
            results.append(dict(domain=domain,split=split,photo=k[0],model=k[1],
                                side=k[2],movement=k[3],v8_angle=a['angle'],v8_error=x,
                                v9_angle=b['angle'],v9_error=y,change=change,
                                short_projection=b['small'],check_landmarks=b['verify']))
    assert len(photos)==418 and len(results)==5508
    return results

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    rows=compare()
    groups={k:[r for r in rows if r['split']==k] for k in ('old','development','check','final','extra')}
    groups['reserved']=groups['final']+groups['extra']
    groups['fresh']=[r for r in rows if r['split']!='old']
    groups['all']=rows
    for group in ('old','reserved','fresh'):
        for category,ids in {'body':[3,5,9],'rotation':[11],'thumb':[17,19],
                             'fingers':range(21,45),'joints':[3,9,*range(17,45)],
                             'forearm_axis':[5], 'pip':[23,29,35,41]}.items():
            groups[group+'_'+category]=[x for x in groups[group] if x['movement'] in ids]
    summary={name:summarize(entries) for name,entries in groups.items()}
    for name,stats in summary.items():
        print(name,stats['attempts'], stats['valid'],stats['improved'],stats['worse'],stats['lost'],stats['added'],
              *[stats[v][key] for key in ['mean','maximum','below9'] for v in ['v8','v9']])
    failed=[x for x in rows if x['change'] in ('worse','lost','added')]
    if failed:
        for row in failed[:20]:
            print('review',row)
        raise SystemExit("A paired error increased or coverage changed")
    if args.write:
        with Path('docs/Photos-v9.csv').open('w',encoding='utf-8-sig',newline='') as f:
            w=csv.DictWriter(f,rows[0].keys())
            w.writeheader()
            w.writerows(rows)
        Path("docs/Photos-v9-summary.json").write_text(json.dumps(summary,indent=2))
