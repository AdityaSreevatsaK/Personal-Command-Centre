import React, { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { bmi, DEMO_DATE, initialState, report, updateDemo } from './model';
import type { Action, ProfileId, Range } from './model';
import './styles.css';

const number = (n: number | null, digits = 0) => n === null ? 'Unavailable' : n.toLocaleString('en-GB', { maximumFractionDigits: digits });
const dateLabel = (d: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));
function Trend({ values, label, unit }: { values: number[]; label: string; unit: string }) {
  const uid = useId();
  if (!values.length) return <p>Unavailable: no observations.</p>;
  const min = Math.min(...values), max = Math.max(...values), span = Math.max(max - min, .1);
  const coords = values.map((v, i) => `${16 + 328 * i / Math.max(1, values.length - 1)},${100 - 80 * (v - min) / span}`);
  return <div className="ha-trend"><div className="ha-trend-label"><strong>{label}</strong><span>{number(values[values.length - 1], 1)} {unit}</span></div>
    <svg viewBox="0 0 360 120" role="img" aria-labelledby={uid}><title id={uid}>{label}: {number(values[0], 1)} to {number(values[values.length - 1], 1)} {unit}; range {number(min, 1)} to {number(max, 1)}</title>
      {[20, 60, 100].map(y => <line key={y} x1="16" x2="344" y1={y} y2={y} stroke="currentColor" opacity=".13" />)}
      <polyline points={coords.join(' ')} fill="none" stroke="var(--ha-accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {coords.map((point, i) => { const [cx, cy] = point.split(','); return <circle key={i} cx={cx} cy={cy} r={i === coords.length - 1 ? 4 : 1.8} fill="var(--ha-accent)" />; })}
    </svg><div className="ha-scale"><span>First observation</span><span>Latest observation</span></div></div>;
}
export default function HealthAnalytics() {
  const [state, setState] = useState(initialState);
  const [profileId, setProfileId] = useState<ProfileId>('a');
  const [range, setRange] = useState<Range>(7);
  const [weight, setWeight] = useState('');
  const [notice, setNotice] = useState('');
  const p = state[profileId], day = p.days[p.days.length - 1], r = report(p, range);
  const weightId = useId();
  const changeProfile = (id: ProfileId) => { setProfileId(id); setWeight(''); setNotice(''); };
  const apply = (action: Action, message: string) => { setState(s => updateDemo(s, profileId, action)); setNotice(`${p.label}: ${message}`); };
  const saveWeight = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const kg = Number(weight);
    if (!weight.trim() || !Number.isFinite(kg) || kg < 20 || kg > 300) { setNotice('Enter a fictional weight between 20 and 300 kg.'); return; }
    apply({ kind: 'weight', kg }, 'Demo weight updated.'); setWeight('');
  };
  const cards = [{ label: 'Steps', value: number(day.steps), detail: `Demo target ${number(p.stepGoal)}` },
    { label: 'Distance', value: `${number(day.distanceKm, 2)} km`, detail: 'Fictional daily total' },
    { label: 'Weight', value: `${number(day.weightKg, 1)} kg`, detail: 'Manual demo observation' },
    { label: 'BMI', value: number(bmi(day.weightKg, p.heightM), 1), detail: 'Calculated, not a medical assessment' }];
  return <section className="ha-feature" aria-label="Synthetic health and analytics">
    <header className="ha-header"><div><p className="ha-kicker">PERSONAL ANALYTICS / DEMO</p><h1>Health &amp; analytics</h1><p>Fictional records only · Fixed demo day {dateLabel(DEMO_DATE)} 2026</p></div><span className="ha-status">Manual demo · Native sync not connected</span></header>
    <div className="ha-toolbar"><div><span className="ha-label">Health profile</span><div className="ha-switch" role="group" aria-label="Health profile">{(['a', 'b'] as const).map(id => <button type="button" key={id} aria-pressed={id === profileId} onClick={() => changeProfile(id)}>{state[id].label}</button>)}</div></div>
      <div><span className="ha-label">Report period</span><div className="ha-switch" role="group" aria-label="Report period">{([7, 30] as const).map(n => <button type="button" key={n} aria-pressed={n === range} onClick={() => setRange(n)}>{n === 7 ? 'Weekly · 7 days' : 'Monthly · 30 days'}</button>)}</div></div></div>
    <div className="ha-grid ha-metrics">{cards.map(c => <article key={c.label} className="ha-card"><span className="ha-label">{c.label}</span><strong className="ha-value">{c.value}</strong><small>{c.detail}</small></article>)}</div>
    <div className="ha-grid ha-two"><article className="ha-card"><div className="ha-heading"><h2>Daily check-in</h2><small>{p.label}</small></div><div className="ha-check"><div><strong>Water</strong><p>{number(day.waterMl)} / {number(p.waterGoalMl)} ml</p></div><div className="ha-switch"><button type="button" disabled={day.waterMl === 0} onClick={() => apply({ kind: 'water', deltaMl: -250 }, 'Water reduced by 250 ml.')}>−250 ml</button><button type="button" disabled={day.waterMl === 6000} onClick={() => apply({ kind: 'water', deltaMl: 250 }, 'Water added: 250 ml.')}>+250 ml</button></div></div>
      <progress aria-label="Demo water goal" value={Math.min(day.waterMl, p.waterGoalMl)} max={p.waterGoalMl} /><div className="ha-check"><div><strong>Supplement check-in</strong><p>Fictional completion only</p></div><button type="button" className="ha-action" aria-pressed={day.supplement} onClick={() => apply({ kind: 'supplement' }, day.supplement ? 'Check-in cleared.' : 'Check-in marked complete.')}>{day.supplement ? 'Completed · undo' : 'Mark complete'}</button></div>
      <form className="ha-form" onSubmit={saveWeight}><label htmlFor={weightId}>Update demo weight (kg)</label><div><input id={weightId} type="number" min="20" max="300" step="0.1" value={weight} onChange={e => setWeight(e.target.value)} placeholder="e.g. 71.2" required /><button type="submit" className="ha-action">Save</button></div></form><p className="ha-feedback" role="status">{notice || 'Changes stay in this preview session only.'}</p></article>
      <article className="ha-card"><div className="ha-heading"><h2>Goal progress</h2><small>Fictional target</small></div><strong className="ha-value">{r.goalProgress === null ? 'Unavailable' : `${r.goalProgress}%`}</strong><progress aria-label="Demo weight goal progress" value={r.goalProgress ?? 0} max="100"/><div className="ha-scale"><span>Start {p.startKg} kg</span><span>Target {p.goalKg} kg</span></div><div className="ha-check"><div><strong>Step goal days</strong><p>Within selected period</p></div><strong>{r.stepGoalDays} / {r.count}</strong></div><small>Targets are examples, not health recommendations. No estimated goal date.</small></article></div>
    <article className="ha-card"><div className="ha-heading"><h2>Trends</h2><small>{dateLabel(r.days[0].date)} – {dateLabel(day.date)}</small></div><div className="ha-grid ha-two"><Trend label="Weight" unit="kg" values={r.days.map(d => d.weightKg)} /><Trend label="BMI" unit="" values={r.days.map(d => bmi(d.weightKg, p.heightM) ?? 0)} /></div><div className="ha-trend-label"><strong>Daily steps</strong><span>{number(r.averageSteps)} average</span></div><div className="ha-bars" role="img" aria-label={`${r.count} fictional daily step totals; average ${number(r.averageSteps)}`}>{r.days.map(d => <span key={d.date} title={`${dateLabel(d.date)}: ${number(d.steps)} steps`} style={{ height: `${Math.max(2, d.steps / Math.max(p.stepGoal, ...r.days.map(x => x.steps)) * 100)}%` }} />)}</div><div className="ha-scale"><span>{dateLabel(r.days[0].date)}</span><span>{dateLabel(day.date)}</span></div></article>
    <article className="ha-card"><div className="ha-heading"><h2>{range === 7 ? 'Weekly' : 'Monthly'} report</h2><small>{r.count}/{r.expected} fictional days · complete</small></div><dl className="ha-report">{[['Average steps/day', number(r.averageSteps)], ['Total distance', `${number(r.distanceKm, 2)} km`], ['Weight change', `${number(r.changeKg, 1)} kg`], ['Average water/day', `${number(r.averageWaterMl)} ml`], ['Supplement check-in days', `${r.supplementDays}/${r.count}`], ['Latest BMI', number(r.latestBmi, 1)]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><small>Deterministic calculations from the selected fictional profile and period. Device sync and medical document storage are not available in this preview.</small></article>
  </section>;
}
