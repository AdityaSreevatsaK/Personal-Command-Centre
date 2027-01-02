// Run: node --test apps/email-timer/worker.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';

const token = 'ab'.repeat(32);
const run = async (t, answer, value = token) => {
  const calls = [];
  t.mock.method(console, 'log', () => {});
  t.mock.method(globalThis, 'fetch', async (...call) => { calls.push(call); return answer(); });
  const error = await worker.scheduled({}, { PCC_TASK_EMAIL_SCHEDULER_TOKEN: value }).then(() => null, e => e.message);
  return { calls, error };
};

test('calls only the fixed address with the token, and accepts 204', async t => {
  const { calls, error } = await run(t, () => new Response(null, { status: 204 }));
  assert.equal(error, null);
  assert.equal(calls.length, 1);
  const [address, options] = calls[0];
  assert.equal(address, 'https://taiyou-home.pages.dev/api/v1/scheduler/task-digest');
  assert.equal(options.method, 'POST');
  assert.equal(options.headers.Authorization, 'Bearer ' + token);
  assert.equal(options.redirect, 'manual');
});

test('fails on any other answer and shows only the status', async t => {
  for (const status of [200, 302, 404, 503]) {
    assert.equal((await run(t, () => new Response('private', { status }))).error, 'PCC_TASK_EMAIL_HTTP_' + status);
  }
  assert.equal((await run(t, () => { throw new Error('private ' + token); })).error, 'PCC_TASK_EMAIL_HTTP_000');
});

test('a missing or malformed token fails without a call', async t => {
  for (const value of [null, '', token.toUpperCase(), token + '\n', token.slice(1)]) {
    const { calls, error } = await run(t, () => new Response(null, { status: 204 }), value);
    assert.equal(error, 'PCC_TASK_EMAIL_TOKEN_INVALID');
    assert.equal(calls.length, 0);
  }
});
