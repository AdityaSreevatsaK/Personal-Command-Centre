import React, { useState } from 'react';
import type { ComponentType } from 'react';

// Explicit allowlist: only reviewed, additive preview feature paths are discovered.
// Missing peer handoffs do not prevent the initial shell from building.
const entries = import.meta.glob<ComponentType>([
  '../features/gateway/index.tsx',
  '../features/intelligence/index.tsx',
  '../features/productivity/index.tsx',
  '../features/health-analytics/index.tsx',
  '../features/automation/index.tsx',
  '../features/auth/index.tsx'
], { eager: true, import: 'default' });
type Page = 'overview' | 'gateway' | 'intelligence' | 'productivity' | 'health-analytics' | 'automation' | 'auth';
type Palette = 'sage' | 'plum' | 'sepia' | 'charcoal';
const pages: { id: Exclude<Page, 'overview'>; name: string; icon: string; description: string }[] = [
  { id: 'gateway', name: 'Gateway', icon: '↗', description: 'Organise applications and reference links.' },
  { id: 'intelligence', name: 'Intelligence', icon: '◉', description: 'Briefings, headlines and calendar examples.' },
  { id: 'productivity', name: 'Productivity', icon: '✓', description: 'Tasks, goals and quick capture.' },
  { id: 'health-analytics', name: 'Health & analytics', icon: '⌁', description: 'Profile-based check-ins and trends.' },
  { id: 'automation', name: 'Notifications', icon: '◷', description: 'Reminders and simulated runs.' },
  { id: 'auth', name: 'Session demo', icon: '◇', description: 'Synthetic sign-in and sign-out presentation.' }
];
function moduleFor(id: string) { return entries['../features/' + id + '/index.tsx']; }
export function PreviewShell() {
  const [page, setPage] = useState<Page>('overview');
  const [collapsed, setCollapsed] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [palette, setPalette] = useState<Palette>('sage');
  const [density, setDensity] = useState<'comfortable' | 'compact'>('comfortable');
  const active = pages.find(p => p.id === page);
  const ready = pages.filter(p => Boolean(moduleFor(p.id))).length;
  function navigate(next: Page) { setPage(next); }
  return <div className="pcc-preview" data-theme={theme} data-palette={palette} data-density={density} data-collapsed={collapsed}>
    <a className="pv-skip" href="#preview-content">Skip to content</a>
    <aside className="pv-sidebar" aria-label="Workspace navigation">
      <div className="pv-brand"><span className="pv-mark" aria-hidden="true">P</span><div className="pv-brand-copy"><strong>Command Centre</strong><small>PERSONAL WORKSPACE</small></div></div>
      <button type="button" className="pv-collapse" onClick={() => setCollapsed(v => !v)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed}>{collapsed ? '»' : '«'}<span className="pv-nav-label">{collapsed ? 'Expand' : 'Collapse'} sidebar</span></button>
      <nav className="pv-nav"><p className="pv-nav-label pv-eyebrow">WORKSPACE</p>
        <button type="button" title="Overview" aria-current={page === 'overview' ? 'page' : undefined} aria-label="Overview" onClick={() => navigate('overview')}><span className="pv-nav-icon" aria-hidden="true">⌂</span><span className="pv-nav-label">Overview</span></button>
        {pages.map(p => <button key={p.id} type="button" title={p.name} aria-label={p.name} aria-current={page === p.id ? 'page' : undefined} onClick={() => navigate(p.id)}><span className="pv-nav-icon" aria-hidden="true">{p.icon}</span><span className="pv-nav-label">{p.name}</span>{!moduleFor(p.id) && <span className="pv-nav-label pv-pending-dot" aria-label="Awaiting module">·</span>}</button>)}
      </nav>
      <div className="pv-side-note"><span className="pv-status-dot" aria-hidden="true"/><span className="pv-nav-label">Local synthetic preview<br/><small>No connected accounts</small></span></div>
    </aside>
    <div className="pv-workspace">
      <header className="pv-toolbar">
        <div><span className="pv-eyebrow">PERSONAL COMMAND CENTRE</span><div className="pv-breadcrumb">Workspace / {active?.name ?? 'Overview'}</div></div>
        <div className="pv-controls" aria-label="Appearance">
          <button type="button" onClick={() => setTheme(t => t === 'light' ? 'dark' : 'light')} aria-pressed={theme === 'dark'}>{theme === 'light' ? '☾ Dark' : '☀ Light'}</button>
          <label><span>Palette</span><select value={palette} onChange={e => setPalette(e.target.value as Palette)}><option value="sage">Sage</option><option value="plum">Plum</option><option value="sepia">Sepia</option><option value="charcoal">Charcoal</option></select></label>
          <button type="button" onClick={() => setDensity(d => d === 'comfortable' ? 'compact' : 'comfortable')} aria-pressed={density === 'compact'}>{density === 'comfortable' ? 'Compact' : 'Comfortable'}</button>
        </div>
      </header>
      <main id="preview-content" className="pv-content" tabIndex={-1}>
        <div className="pv-demo-strip" role="note"><span className="pv-status-dot" aria-hidden="true"/> SYNTHETIC WORKSPACE <span>Fictional fixtures · session memory only · no live services</span></div>
        <section hidden={page !== 'overview'} aria-label="Overview">
          <div className="pv-hero"><div><p className="pv-eyebrow">YOUR WORKSPACE, IN ONE PLACE</p><h1>Make space for what matters.</h1><p>Explore a working local preview of your daily command centre. Everything here is a demonstration, not a connection to your personal accounts.</p><button type="button" className="pv-primary" onClick={() => navigate('gateway')}>Open gateway <span aria-hidden="true">↗</span></button></div><div className="pv-hero-stat"><span className="pv-eyebrow">PREVIEW MODULES</span><strong>{ready}<small> / {pages.length}</small></strong><span>Integrated in this build</span><div className="pv-meter" aria-label={ready + ' modules integrated'}><span style={{width: (ready / pages.length * 100) + '%'}}/></div></div></div>
          <div className="pv-section-heading"><div><p className="pv-eyebrow">WORKSPACE DIRECTORY</p><h2>Explore your modules</h2></div><span className="pv-muted">Choose a screen to get started</span></div>
          <div className="pv-tiles">{pages.map(p => <button type="button" className="pv-tile" key={p.id} onClick={() => navigate(p.id)}><span className="pv-tile-icon" aria-hidden="true">{p.icon}</span><strong>{p.name}</strong><span>{p.description}</span><small>{moduleFor(p.id) ? 'Interactive demo' : 'Awaiting integration'} <span aria-hidden="true">↗</span></small></button>)}</div>
        </section>
        {pages.map(p => { const Feature = moduleFor(p.id); return <section key={p.id} hidden={page !== p.id} aria-label={p.name} className="pv-feature">
          <div className="pv-section-heading"><div><p className="pv-eyebrow">SYNTHETIC MODULE</p><h1>{p.name}</h1><p className="pv-muted">{p.description}</p></div><button type="button" onClick={() => navigate('overview')}>← Overview</button></div>
          {Feature ? <Feature /> : <div className="pv-unavailable"><h2>Module awaiting integration</h2><p>This screen will become interactive when its reviewed component is included in the preview branch. No live functionality is represented here.</p><button type="button" onClick={() => navigate('gateway')}>Explore the working gateway</button></div>}
        </section>; })}
        <footer className="pv-footer">Personal Command Centre <span>·</span> Local synthetic preview <span>·</span> Reload resets all demo state</footer>
      </main>
    </div>
  </div>;
}
