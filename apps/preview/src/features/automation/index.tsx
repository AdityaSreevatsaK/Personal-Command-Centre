import React, { useId, useReducer, useState } from 'react';
import { jobs, reminders, previewPort, selectNotices, unreadCount, type Category, type Filter, type JobId } from './model';
import './automation.css';

const categories: readonly (Category | 'all')[] = ['all', 'Briefing', 'Reminders', 'Reports', 'Backup'];
const filters: readonly Filter[] = ['all', 'unread', 'read'];
export default function AutomationPreview() {
  const [state, dispatch] = useReducer(previewPort.dispatch, undefined, previewPort.initial);
  const [filter, setFilter] = useState<Filter>('all');
  const [category, setCategory] = useState<Category | 'all'>('all');
  const [search, setSearch] = useState('');
  const [jobId, setJobId] = useState<JobId>('briefing');
  const [feedback, setFeedback] = useState('');
  const id = useId();
  const selected = jobs.find(job => job.id === jobId) ?? jobs[0]!;
  const notices = selectNotices(state, filter, category, search);
  const unread = unreadCount(state);
  function simulate() {
    dispatch({ type: 'simulate', job: selected.id });
    setFeedback(`${selected.label}: ${selected.simulatedOutcome === 'completed' ? 'sample result added to history and inbox' : 'simulation blocked, no backup attempted'}. Preview only.`);
  }
  function reset() {
    dispatch({ type: 'reset' }); setFilter('all'); setCategory('all'); setSearch(''); setJobId('briefing'); setFeedback('Demo restored to its initial state.');
  }
  return (
    <section className="pcc-automation" aria-labelledby={`${id}-heading`}>
      <header className="pa-heading">
        <div><p className="pa-eyebrow">WORKSPACE / AUTOMATION</p><h1 id={`${id}-heading`}>Notifications &amp; automation</h1><p className="pa-muted">Your sample agenda, inbox and automation activity in one place.</p></div>
        <button type="button" className="pa-secondary" onClick={reset}>Reset demo</button>
      </header>
      <p className="pa-disclaimer"><strong>Synthetic preview</strong> · Fictional demo day and in-memory state. No scheduled jobs, email, backups or providers are connected.</p>
      <div className="pa-metrics" aria-label="Preview summary">
        <div><span>Unread notifications</span><strong>{unread}</strong><small>{state.notices.length} in demo inbox</small></div>
        <div><span>Upcoming reminders</span><strong>{reminders.length}</strong><small>Fictional agenda</small></div>
        <div><span>Simulated runs</span><strong>{state.sequence}</strong><small>{state.runs.filter(r => r.result === 'blocked').length} blocked in retained history</small></div>
      </div>
      <div className="pa-columns">
        <section className="pa-card" aria-labelledby={`${id}-inbox`}>
          <div className="pa-card-head"><div><p className="pa-eyebrow">IN-APP ONLY</p><h2 id={`${id}-inbox`}>Inbox</h2></div><button type="button" className="pa-secondary" disabled={unread === 0} onClick={() => { dispatch({ type: 'read-all' }); setFeedback('All demo notifications marked read.'); }}>Mark all read</button></div>
          <div className="pa-tabs" aria-label="Notification status filter">{filters.map(f => <button type="button" key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : f === 'read' ? 'Read' : `Unread (${unread})`}</button>)}</div>
          <div className="pa-controls"><label>Search<input value={search} maxLength={100} onChange={e => setSearch(e.currentTarget.value)} placeholder="Search notifications" /></label><label>Category<select value={category} onChange={e => setCategory(e.currentTarget.value as Category | 'all')}>{categories.map(c => <option key={c} value={c}>{c === 'all' ? 'All categories' : c}</option>)}</select></label></div>
          <p className="pa-count" aria-live="polite">{notices.length} matching notification{notices.length === 1 ? '' : 's'}</p>
          {notices.length === 0 ? <p className="pa-empty">No notifications match these filters.</p> : <ul className="pa-list">{notices.map(n => <li key={n.id} className={n.read ? '' : 'pa-unread'}><div className="pa-item"><div><span className="pa-meta">{n.category} · {n.created}</span><h3>{n.title}</h3><p>{n.detail}</p></div><button type="button" className="pa-secondary pa-read" aria-label={`${n.read ? 'Mark unread' : 'Mark read'}: ${n.title}`} onClick={() => { dispatch({ type: 'toggle-read', id: n.id }); setFeedback(n.read ? 'Notification marked unread.' : 'Notification marked read.'); }}>{n.read ? 'Mark unread' : 'Mark read'}</button></div>{!n.read && <span className="pa-unread-label">Unread</span>}</li>)}</ul>}
        </section>
        <div className="pa-stack">
          <section className="pa-card" aria-labelledby={`${id}-agenda`}>
            <div className="pa-card-head"><div><p className="pa-eyebrow">DEMO AGENDA</p><h2 id={`${id}-agenda`}>Coming up</h2></div><span className="pa-meta">Fixed sample times</span></div>
            <ul className="pa-list">{reminders.map(r => <li key={r.id}><span className="pa-meta">{r.due}</span><h3>{r.title}</h3><p>{r.detail}</p></li>)}</ul>
          </section>
          <section className="pa-card" aria-labelledby={`${id}-simulate`}>
            <p className="pa-eyebrow">MANUAL SIMULATION</p><h2 id={`${id}-simulate`}>Try an automation</h2><p className="pa-muted">Select a fictional job and generate a local result.</p>
            <label className="pa-job-picker">Automation<select value={jobId} onChange={e => setJobId(e.currentTarget.value as JobId)}>{jobs.map(job => <option key={job.id} value={job.id}>{job.label}</option>)}</select></label>
            <div className="pa-job-detail"><span className="pa-meta">{selected.cadence} · illustrative schedule</span><p>{selected.description}</p></div>
            <button type="button" className="pa-primary" onClick={simulate}>Simulate run</button>
            <p className="pa-feedback" role="status">{feedback || 'No action taken. Simulation never invokes a real job.'}</p>
          </section>
        </div>
      </div>
      <section className="pa-card" aria-labelledby={`${id}-history`}>
        <div className="pa-card-head"><div><p className="pa-eyebrow">LOCAL RESULTS</p><h2 id={`${id}-history`}>Simulation history</h2></div><span className="pa-meta">Last {state.runs.length} of {state.sequence} runs</span></div>
        {state.runs.length === 0 ? <p className="pa-empty">No simulated runs yet. Use “Simulate run” to create a result.</p> : <ul className="pa-list">{state.runs.map(r => <li key={r.id}><div className="pa-item"><div><span className="pa-meta">Simulation #{r.sequence}</span><h3>{jobs.find(j => j.id === r.job)?.label ?? 'Demo job'}</h3><p>{r.detail}</p></div><span className={`pa-result pa-${r.result}`}>{r.result === 'completed' ? 'Simulated complete' : 'Simulated blocked'}</span></div></li>)}</ul>}
      </section>
    </section>
  );
}
