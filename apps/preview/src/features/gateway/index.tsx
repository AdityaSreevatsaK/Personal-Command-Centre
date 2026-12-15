import React, { useRef, useState } from 'react';
import { LIMITS, searchDirectory, type Category, type Link, type Command, type Failure } from '../../../../api/src/modules/gateway/domain';
import { createDemoGateway, changeDemoGateway, demoDestination } from './model';
import './gateway-preview.css';

type Editor = { kind: 'category'; record: Category | null } | { kind: 'link'; record: Link | null };
const errors: Record<Failure, string> = {
  INVALID_INPUT: 'Check the name, order and fictional HTTPS destination (.invalid only).',
  FORBIDDEN: 'This example is unavailable.', NOT_FOUND: 'That item no longer exists.',
  CONFLICT: 'Resolve the conflicting item or move its applications before deleting.',
  PRECONDITION_REQUIRED: 'Reopen the editor before saving.', PRECONDITION_FAILED: 'The item changed. Reopen its editor.',
  RATE_LIMITED: 'The directory limit has been reached.'
};
export default function GatewayPreview() {
  const [model, setModel] = useState(createDemoGateway);
  const current = useRef(model);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('all');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [label, setLabel] = useState('');
  const [order, setOrder] = useState('10');
  const [categoryId, setCategoryId] = useState('');
  const [url, setUrl] = useState('');
  const [notice, setNotice] = useState('');
  const [inspected, setInspected] = useState<string | null>(null);
  const directory = model.state.directory;
  const visible = searchDirectory(directory, query);
  const categories = visible.categories.filter(c => selected === 'all' || selected === c.id);
  const destination = directory.links.find(l => l.id === inspected);
  function run(command: Command, message: string) {
    const result = changeDemoGateway(current.current, command);
    if (!result.ok) { setNotice(errors[result.code]); return false; }
    current.current = result.model;
    setModel(result.model);
    setNotice(message);
    return true;
  }
  function open(next: Editor) {
    setEditor(next); setLabel(next.record?.label ?? ''); setOrder(String(next.record?.order ?? 10)); setNotice('');
    if (next.kind === 'link') { setCategoryId(next.record?.categoryId ?? (selected !== 'all' ? selected : directory.categories[0]?.id ?? '')); setUrl(next.record?.url ?? 'https://example.invalid/'); }
  }
  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    const numeric = order.trim() === '' ? Number.NaN : Number(order);
    const base = { label, order: numeric };
    const command: Command = editor.kind === 'category'
      ? editor.record ? { kind: 'editCategory', id: editor.record.id, revision: editor.record.revision, ...base } : { kind: 'createCategory', ...base }
      : editor.record ? { kind: 'editLink', id: editor.record.id, revision: editor.record.revision, categoryId, url, ...base } : { kind: 'createLink', categoryId, url, ...base };
    if (run(command, editor.record ? 'Changes saved in this demo.' : 'Added to this demo.')) setEditor(null);
  }
  function removeCategory(c: Category) {
    if (run({ kind: 'deleteCategory', id: c.id, revision: c.revision }, 'Empty category removed.')) {
      if (selected === c.id) setSelected('all');
      if (editor?.record?.id === c.id) setEditor(null);
    }
  }
  function removeLink(l: Link) {
    if (run({ kind: 'deleteLink', id: l.id, revision: l.revision }, 'Application removed.')) {
      if (inspected === l.id) setInspected(null);
      if (editor?.record?.id === l.id) setEditor(null);
    }
  }
  return <div className="pv-gateway">
    <div className="gw-summary"><div><span>APPLICATIONS</span><strong>{directory.links.length}</strong></div><div><span>CATEGORIES</span><strong>{directory.categories.length}</strong></div><div><span>DESTINATIONS</span><strong>Demo only</strong><small>HTTPS .invalid examples, never opened</small></div></div>
    <div className="gw-toolbar"><label className="gw-search"><span>Search directory</span><input type="search" maxLength={120} placeholder="Search name, category or host" value={query} onChange={e => setQuery(e.target.value)} /></label><div className="gw-actions"><button type="button" onClick={() => open({ kind: 'category', record: null })}>+ Category</button><button type="button" className="gw-primary" disabled={!directory.categories.length} onClick={() => open({ kind: 'link', record: null })}>+ Application</button></div></div>
    <div className="gw-categories" aria-label="Filter by category"><button type="button" aria-pressed={selected === 'all'} onClick={() => setSelected('all')}>All ({directory.links.length})</button>{directory.categories.map(c => <button key={c.id} type="button" aria-pressed={selected === c.id} onClick={() => setSelected(c.id)}>{c.label} ({directory.links.filter(l => l.categoryId === c.id).length})</button>)}</div>
    <p className="gw-status" role="status" aria-live="polite">{notice || 'Use fictional labels and destinations. Changes reset on reload.'}</p>
    {editor && <form className="gw-editor" onSubmit={save}><h2>{editor.record ? 'Edit' : 'Add'} {editor.kind === 'category' ? 'category' : 'application'}</h2><div className="gw-fields">
      <label>Name<input autoFocus required maxLength={(editor.kind === 'category' ? LIMITS.categoryLabel : LIMITS.linkLabel) * 2} value={label} onChange={e => setLabel(e.target.value)} /></label>
      <label>Display order<input required type="number" min={0} max={LIMITS.order} step={1} value={order} onChange={e => setOrder(e.target.value)} /></label>
      {editor.kind === 'link' && <><label>Category<select required value={categoryId} onChange={e => setCategoryId(e.target.value)}><option value="">Choose category</option>{directory.categories.map(c => <option value={c.id} key={c.id}>{c.label}</option>)}</select></label><label>Fictional HTTPS URL<input type="url" required maxLength={LIMITS.url} value={url} onChange={e => setUrl(e.target.value)} /></label></>}
    </div><div className="gw-actions"><button className="gw-primary" type="submit">Save {editor.kind === 'category' ? 'category' : 'application'}</button><button type="button" onClick={() => setEditor(null)}>Cancel</button></div></form>}
    {destination && <section className="gw-inspect" aria-label="Selected destination"><div><span className="gw-kicker">LOCAL INSPECTION ONLY</span><h3>{destination.label}</h3><code>{destination.url}</code><p>No request or external navigation has been made.</p></div><button type="button" onClick={() => setInspected(null)}>Close</button></section>}
    {!categories.length && <div className="gw-empty"><h3>{query ? 'No matching applications' : 'No categories to display'}</h3><p>{query ? 'Try another name or host.' : 'Add a category to organise your links.'}</p><button type="button" onClick={() => { setQuery(''); setSelected('all'); }}>Clear filters</button></div>}
    {categories.map(c => { const links = visible.links.filter(l => l.categoryId === c.id); const hasLinks = directory.links.some(l => l.categoryId === c.id); return <section key={c.id} className="gw-group"><div className="gw-group-head"><div><h2>{c.label}</h2><small>{links.length} visible · order {c.order}</small></div><div className="gw-actions"><button type="button" onClick={() => open({kind:'category',record:c})}>Edit category</button><button type="button" disabled={hasLinks} title={hasLinks ? 'Move or delete applications first' : 'Delete empty category'} onClick={() => removeCategory(c)}>Delete category</button></div></div>
      {links.length ? <div className="gw-grid">{links.map(l => <article className="gw-app" key={l.id}><div className="gw-app-head"><span className="gw-app-mark" aria-hidden="true">{Array.from(l.label)[0]?.toUpperCase()}</span><div><h3>{l.label}</h3><small>{demoDestination(l.url)?.host ?? 'Invalid destination'}</small></div></div><div className="gw-actions"><button className="gw-inspect-button" type="button" onClick={() => setInspected(l.id)}>Inspect destination</button><button type="button" aria-label={'Edit ' + l.label} onClick={() => open({kind:'link',record:l})}>Edit</button><button type="button" aria-label={'Delete ' + l.label} onClick={() => removeLink(l)}>Delete</button></div></article>)}</div> : <p className="gw-empty-line">No visible applications in this category.</p>}
    </section>; })}
  </div>;
}
