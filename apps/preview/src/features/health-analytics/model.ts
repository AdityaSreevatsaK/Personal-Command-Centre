export type ProfileId = 'a' | 'b';
export type Range = 7 | 30;
export type Day = { date: string; steps: number; distanceKm: number; weightKg: number; waterMl: number; supplement: boolean };
export type Profile = { id: ProfileId; label: string; heightM: number; startKg: number; goalKg: number; stepGoal: number; waterGoalMl: number; days: Day[] };
export type DemoState = Record<ProfileId, Profile>;
export const DEMO_DATE = '2026-11-30';
const round = (n: number, places = 1) => Math.round(n * 10 ** places) / 10 ** places;
export function initialState(): DemoState {
  const make = (id: ProfileId): Profile => {
    const a = id === 'a', startKg = a ? 72 : 68, goalKg = a ? 70 : 66;
    return { id, label: a ? 'Profile A' : 'Profile B', heightM: a ? 1.70 : 1.65, startKg, goalKg,
      stepGoal: a ? 8000 : 6000, waterGoalMl: 2000,
      days: Array.from({ length: 30 }, (_, i) => {
        const date = new Date(Date.UTC(2026, 10, i + 1)).toISOString().slice(0, 10);
        const steps = (a ? 6500 : 4600) + ((i * 719 + (a ? 0 : 531)) % 3200);
        return { date, steps, distanceKm: round(steps * (a ? .0007 : .00065), 2),
          weightKg: round(startKg - i * .04 + ((i % 3) - 1) * .1),
          waterMl: 1250 + (i % 5) * 250, supplement: i % 4 !== 0 };
      }) };
  };
  return { a: make('a'), b: make('b') };
}
export function bmi(weightKg: number, heightM: number): number | null {
  return Number.isFinite(weightKg) && weightKg > 0 && Number.isFinite(heightM) && heightM > 0 ? round(weightKg / heightM ** 2) : null;
}
export function report(profile: Profile, range: Range) {
  const days = profile.days.slice(-range);
  const count = days.length;
  const sum = (key: 'steps' | 'distanceKm' | 'waterMl') => days.reduce((n, d) => n + d[key], 0);
  const latest = days[count - 1];
  const first = days[0];
  return { days, count, expected: range, averageSteps: count ? Math.round(sum('steps') / count) : null,
    distanceKm: count ? round(sum('distanceKm'), 2) : null,
    averageWaterMl: count ? Math.round(sum('waterMl') / count) : null,
    latestWeightKg: latest?.weightKg ?? null, latestBmi: latest ? bmi(latest.weightKg, profile.heightM) : null,
    changeKg: latest && first ? round(latest.weightKg - first.weightKg) : null,
    supplementDays: days.filter(d => d.supplement).length,
    stepGoalDays: days.filter(d => d.steps >= profile.stepGoal).length,
    goalProgress: latest && profile.startKg !== profile.goalKg ? Math.max(0, Math.min(100, Math.round(100 * (profile.startKg - latest.weightKg) / (profile.startKg - profile.goalKg)))) : null };
}
export type Action = { kind: 'water'; deltaMl: 250 | -250 } | { kind: 'supplement' } | { kind: 'weight'; kg: number };
export function updateDemo(state: DemoState, id: ProfileId, action: Action): DemoState {
  const p = state[id]; const index = p.days.findIndex(d => d.date === DEMO_DATE);
  if (index < 0) return state;
  const old = p.days[index]; let next: Day;
  switch (action.kind) {
    case 'water':
      if (action.deltaMl !== 250 && action.deltaMl !== -250) return state;
      next = { ...old, waterMl: Math.max(0, Math.min(6000, old.waterMl + action.deltaMl)) }; break;
    case 'supplement': next = { ...old, supplement: !old.supplement }; break;
    case 'weight':
      if (!Number.isFinite(action.kg) || action.kg < 20 || action.kg > 300) return state;
      next = { ...old, weightKg: round(action.kg) }; break;
  }
  return { ...state, [id]: { ...p, days: p.days.map((d, i) => i === index ? next : d) } };
}
