"""Independent, standard-library reference verifier; not a production solver."""
import json,itertools,pathlib,csv
root=pathlib.Path(__file__).parent
f=json.loads((root/'protect_your_cash_fixture.json').read_text())
def evaluate(ids):
    deltas=[0]*(f['days']+1)
    for e in f['events']: deltas[e['day']]+=e['amount_egp']
    selected=[a for a in f['interventions'] if a['id'] in ids]
    for a in selected:
        if a['original_event_id'] is None:
            deltas[a['new_day']]+=a['draw_egp']; deltas[a['repayment_day']]-=a['repayment_egp']
        else:
            e=next(e for e in f['events'] if e['id']==a['original_event_id'])
            deltas[e['day']]-=e['amount_egp']; deltas[a['new_day']]+=e['amount_egp']; deltas[a['cost_day']]-=a['cost_egp']
    bal=f['opening_cash_egp']; path=[]
    for d in range(1,f['days']+1): bal+=deltas[d]; path.append(bal)
    low=min(path); gap=max(0,f['minimum_reserve_egp']-low); cost=sum(a['cost_egp'] for a in selected)
    return (max(0,-low),gap,cost,len(ids),''.join(ids)),low,bal,path
expected=list(csv.DictReader((root/'expected_results.csv').open(encoding='utf-8-sig')))
for row in expected:
    ids=[] if row['selected']=='none' else row['selected'].split('+')
    score,low,end,path=evaluate(ids)
    assert low==int(row['minimum_egp']) and end==int(row['ending_egp']) and score[1]==int(row['reserve_gap_egp']),row
all_sets=[s for n in range(4) for s in itertools.combinations(f['default_eligible'],n)]
assert min(all_sets,key=lambda ids:evaluate(ids)[0])==('A','B','C')
assert not any(evaluate(s)[1]>=f['minimum_reserve_egp'] for s in all_sets)
assert evaluate([])[3][39]==-35000 and all(v>=30000 for v in evaluate([])[3][:39])
print('PASS: 8 original combinations; ABC best partial; reserve infeasible; ABCF optional conditional target feasible; day 40 baseline breach.')
for eligible,expected_ids,expected_low in [('BC',('B','C'),-5000),('AC',('A','C'),2000),('ABCF',('A','B','C','F'),35000)]:
    subsets=[s for n in range(len(eligible)+1) for s in itertools.combinations(eligible,n)]
    best=min(subsets,key=lambda ids:evaluate(ids)[0])
    assert best==expected_ids and evaluate(best)[1]==expected_low
assert evaluate(('A','B','C','F'))[3][74] == evaluate(('A','B','C','F'))[3][73]-16000
print('PASS: availability changes A/B; optional facility search and D75 repayment.')
