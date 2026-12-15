// Preview-only synthetic model. No production eligibility or execution authority.
export type Category = 'Briefing' | 'Reminders' | 'Reports' | 'Backup';
export type JobId = 'briefing' | 'reminders' | 'report' | 'backup';
export type Filter = 'all' | 'unread' | 'read';
export type Notice = Readonly<{ id: string; title: string; detail: string; category: Category; created: string; read: boolean }>;
export type Reminder = Readonly<{ id: string; title: string; detail: string; due: string; category: Category }>;
export type Run = Readonly<{ id: string; job: JobId; result: 'completed' | 'blocked'; detail: string; sequence: number }>;
export type Job = Readonly<{ id: JobId; label: string; category: Category; cadence: string; description: string; simulatedOutcome: 'completed' | 'blocked' }>;
export type State = Readonly<{ notices: readonly Notice[]; runs: readonly Run[]; sequence: number }>;
export type Action = { type: 'toggle-read'; id: string } | { type: 'read-all' } | { type: 'simulate'; job: JobId } | { type: 'reset' };
export const jobs: readonly Job[] = [
  { id: 'briefing', label: 'Morning briefing', category: 'Briefing', cadence: 'Daily', description: 'Compose a sample briefing from fictional cached items.', simulatedOutcome: 'completed' },
  { id: 'reminders', label: 'Reminder digest', category: 'Reminders', cadence: 'Daily', description: 'Create a sample in-app digest, without sending email.', simulatedOutcome: 'completed' },
  { id: 'report', label: 'Weekly report', category: 'Reports', cadence: 'Weekly', description: 'Summarise fictional activity for the demo week.', simulatedOutcome: 'completed' },
  { id: 'backup', label: 'Encrypted backup', category: 'Backup', cadence: 'Daily', description: 'Show the blocked state when verified recovery evidence is unavailable.', simulatedOutcome: 'blocked' },
];
export const reminders: readonly Reminder[] = [
  { id: 'r1', title: 'Review sample task list', detail: 'Productivity · fictional agenda', due: 'Today · 14:00', category: 'Reminders' },
  { id: 'r3', title: 'Read next morning briefing', detail: 'Intelligence · fictional agenda', due: 'Tomorrow · 07:00', category: 'Briefing' },
  { id: 'r2', title: 'Weekly activity review', detail: 'Reports · fictional agenda', due: 'Tomorrow · 09:00', category: 'Reports' },
];
const seed: readonly Notice[] = [
  { id: 'n1', title: 'Sample briefing ready', detail: 'Three fictional headlines are available in the demonstration.', category: 'Briefing', created: 'Demo day · 07:00', read: false },
  { id: 'n2', title: 'Sample task due today', detail: 'Review the fictional agenda before the afternoon.', category: 'Reminders', created: 'Demo day · 09:00', read: false },
  { id: 'n3', title: 'Weekly report example', detail: 'An illustrative summary was added to the preview inbox.', category: 'Reports', created: 'Previous demo day', read: true },
];
export const MAX_HISTORY = 24;
export const MAX_NOTICES = 40;
export const initialState = (): State => ({ notices: seed.map(n => ({ ...n })), runs: [], sequence: 0 });
export function selectNotices(state: State, filter: Filter, category: Category | 'all', search: string): readonly Notice[] {
  const query = search.trim().toLowerCase();
  return state.notices.filter(n => (filter === 'all' || (filter === 'read' ? n.read : !n.read)) && (category === 'all' || n.category === category) && `${n.title} ${n.detail} ${n.category}`.toLowerCase().includes(query));
}
export const unreadCount = (state: State): number => state.notices.filter(n => !n.read).length;
export function reduce(state: State, action: Action): State {
  switch (action.type) {
    case 'reset': return initialState();
    case 'toggle-read': return { ...state, notices: state.notices.map(n => n.id === action.id ? { ...n, read: !n.read } : n) };
    case 'read-all': return { ...state, notices: state.notices.map(n => n.read ? n : { ...n, read: true }) };
    case 'simulate': {
      const job = jobs.find(j => j.id === action.job);
      if (!job || !Number.isSafeInteger(state.sequence) || state.sequence >= Number.MAX_SAFE_INTEGER) return state;
      const sequence = state.sequence + 1;
      const completed = job.simulatedOutcome === 'completed';
      const detail = completed ? 'Preview-only sample result created. No external work executed.' : 'Preview blocked: independently verified recovery evidence is not available. No backup attempted.';
      const run: Run = { id: `run-${sequence}`, job: job.id, result: job.simulatedOutcome, detail, sequence };
      const notice: Notice = { id: `simulation-${sequence}`, title: `${job.label}: simulation ${run.result}`, detail, category: job.category, created: `Simulation #${sequence}`, read: false };
      return { sequence, runs: [run, ...state.runs].slice(0, MAX_HISTORY), notices: [notice, ...state.notices].slice(0, MAX_NOTICES) };
    }
  }
}
// Pure typed port for host-independent in-memory interactions. Not a production API.
export interface AutomationPreviewPort { initial(): State; dispatch(state: State, action: Action): State }
export const previewPort: AutomationPreviewPort = { initial: initialState, dispatch: reduce };
