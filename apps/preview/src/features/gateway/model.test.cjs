// Compile model.ts with the reviewed TypeScript compiler, then set PCC_PREVIEW_MODEL_JS.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const modelFile = process.env.PCC_PREVIEW_MODEL_JS;
assert.ok(modelFile, 'Set PCC_PREVIEW_MODEL_JS to the compiled model.js path');
const { createDemoGateway, changeDemoGateway, demoDestination } = require(path.resolve(modelFile));
const apply = (model, command) => {
  const result = changeDemoGateway(model, command);
  assert.equal(result.ok, true);
  return result.model;
};
test('preview category and application CRUD uses unique IDs and keeps initial fixtures independent', () => {
  const original = createDemoGateway();
  let model = apply(original, { kind: 'createCategory', label: 'Demo collection', order: 5 });
  model = apply(model, { kind: 'createLink', categoryId: 'demo-1', label: 'Example', url: 'https://EXAMPLE.invalid/reference', order: 1 });
  const link = model.state.directory.links.find(x => x.id === 'demo-2');
  assert.equal(link.url, 'https://example.invalid/reference');
  assert.deepEqual(changeDemoGateway(model, { kind: 'deleteCategory', id: 'demo-1', revision: 1 }), { ok: false, code: 'CONFLICT' });
  model = apply(model, { kind: 'editCategory', id: 'demo-1', revision: 1, label: 'Updated collection', order: 9 });
  model = apply(model, { kind: 'editLink', id: 'demo-2', revision: 1, categoryId: 'fixture-work', label: 'Moved example', url: 'https://moved.invalid/', order: 2 });
  model = apply(model, { kind: 'deleteCategory', id: 'demo-1', revision: 2 });
  model = apply(model, { kind: 'deleteLink', id: 'demo-2', revision: 2 });
  assert.equal(model.state.directory.links.length, 4);
  assert.equal(model.state.directory.categories.length, 3);
  assert.equal(model.nextId, 3);
  assert.deepEqual(original, createDemoGateway());
});
test('preview destination restriction rejects real hosts and unsafe inputs without changing model', () => {
  const model = createDemoGateway();
  for (const url of ['https://example.org/', 'https://localhost/', 'https://127.0.0.1/', 'https://example.invalid:444/', 'http://example.invalid/', 'https://example.invalid/?q=1', 'https://example.invalid/#part', 'https://user@example.invalid/', 'javascript:alert(1)', 'https://example.invalid.example.org/']) {
    assert.equal(demoDestination(url), null, url);
    assert.deepEqual(changeDemoGateway(model, { kind: 'createLink', categoryId: 'fixture-work', label: 'Invalid', order: 1, url }), { ok: false, code: 'INVALID_INPUT' });
  }
  assert.ok(demoDestination('https://sub.example.invalid/path'));
  assert.equal(model.nextId, 1);
  assert.equal(model.state.directory.links.length, 4);
});
test('preview mutation rejects stale revision without advancing allocation or changing records', () => {
  const model = createDemoGateway();
  const updated = apply(model, { kind: 'editLink', id: 'fixture-board', revision: 1, label: 'New label', url: 'https://board.invalid/', categoryId: 'fixture-work', order: 10 });
  assert.deepEqual(changeDemoGateway(updated, { kind: 'deleteLink', id: 'fixture-board', revision: 1 }), { ok: false, code: 'PRECONDITION_FAILED' });
  assert.equal(updated.nextId, 1);
  assert.equal(updated.state.directory.links.find(x => x.id === 'fixture-board').revision, 2);
});
