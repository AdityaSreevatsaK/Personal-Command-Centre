import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, report, updateDemo, bmi, DEMO_DATE } from './model.ts';
test('isolated deterministic fixture profiles and periods', () => {
  const s = initialState(); assert.deepEqual(s, initialState()); assert.notDeepEqual(s.a.days, s.b.days);
  for (const p of Object.values(s)) { assert.equal(p.days.length, 30); assert.equal(p.days.at(-1).date, DEMO_DATE); assert.equal(report(p, 7).count, 7); assert.equal(report(p, 30).count, 30); }
});
test('water and supplement check-ins are isolated and update reports', () => {
  const s = initialState(); const a = updateDemo(s, 'a', { kind: 'water', deltaMl: 250 });
  assert.equal(a.b, s.b); assert.equal(a.a.days.at(-1).waterMl, s.a.days.at(-1).waterMl + 250);
  assert.equal(report(a.a, 7).averageWaterMl, Math.round((s.a.days.slice(-7).reduce((n,d)=>n+d.waterMl,0)+250)/7));
  const b = updateDemo(a, 'a', { kind: 'supplement' }); assert.notEqual(b.a.days.at(-1).supplement, a.a.days.at(-1).supplement); assert.equal(b.b, s.b);
  const c = updateDemo(b, 'a', { kind: 'water', deltaMl: -250 }); assert.equal(c.a.days.at(-1).waterMl,s.a.days.at(-1).waterMl);
});
test('weight updates BMI and goal progress, invalid values rejected', () => {
  const s = initialState(); const next = updateDemo(s, 'b', { kind: 'weight', kg: s.b.goalKg });
  assert.equal(next.a,s.a); assert.equal(report(next.b,30).goalProgress,100); assert.equal(report(next.b,7).latestBmi,bmi(s.b.goalKg,s.b.heightM));
  for (const kg of [0, Infinity, NaN, 301]) assert.equal(updateDemo(s,'b',{kind:'weight',kg}),s);
});
test('report arithmetic and missing inputs', () => {
  const p = initialState().a; const r = report(p,7); const days = p.days.slice(-7);
  assert.equal(r.averageSteps,Math.round(days.reduce((n,d)=>n+d.steps,0)/7)); assert.equal(r.stepGoalDays,days.filter(d=>d.steps>=p.stepGoal).length);
  assert.equal(report({...p,days:[]},7).averageSteps,null); assert.equal(bmi(70,0),null);
});
test('water clamps and previous state remains unchanged', () => {
  const s=initialState(); let next=s; for(let i=0;i<40;i++)next=updateDemo(next,'a',{kind:'water',deltaMl:250}); assert.equal(next.a.days.at(-1).waterMl,6000);
  for(let i=0;i<40;i++)next=updateDemo(next,'a',{kind:'water',deltaMl:-250}); assert.equal(next.a.days.at(-1).waterMl,0); assert.equal(s.a.days.at(-1).waterMl,2250); assert.equal(next.b,s.b);
});
