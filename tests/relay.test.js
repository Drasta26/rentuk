// Tests for the chat relay (relay/worker.mjs) with Anthropic's API replaced by a stub.
const test = require('node:test');
const assert = require('node:assert/strict');

const ORIGIN = 'https://rentuk.bimuti.com';
const env = { ALLOWED_ORIGINS: ORIGIN, ANTHROPIC_API_KEY: 'test-key-not-real', RATE_LIMITER: { limit: async () => ({ success: true }) } };
const load = () => import('../relay/worker.mjs');
const post = (body, origin = ORIGIN) => new Request('https://relay.test/', {
  method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body)
});

function stubAnthropic() {
  const calls = [];
  global.fetch = async (url, opts) => {
    calls.push({ url, opts, body: JSON.parse(opts.body) });
    return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Every five years.' }] }), { status: 200 });
  };
  return calls;
}

test('relay forwards a valid question with fixed model and secret key', async () => {
  const { default: worker } = await load();
  const calls = stubAnthropic();
  const res = await worker.fetch(post({ messages: [{ role: 'user', content: 'How often is an EICR needed?' }], summary: 'Score 64' }), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.model, 'claude-opus-5-5');
  assert.equal(calls[0].body.max_tokens, 1500);
  assert.equal(calls[0].opts.headers['x-api-key'], 'test-key-not-real');
  // Anything the caller adds (such as a summary) never reaches the system prompt.
  assert.ok(!calls[0].body.system.includes('Score 64'));
  assert.deepEqual(Object.keys(JSON.parse(calls[0].opts.body)).sort(), ['cache_control', 'fallbacks', 'max_tokens', 'messages', 'model', 'output_config', 'system']);
  assert.deepEqual(calls[0].body.cache_control, { type: 'ephemeral' });
  assert.ok(!(await res.text()).includes('test-key-not-real'));
});

test('relay refuses other websites, other methods and missing key', async () => {
  const { default: worker } = await load();
  const calls = stubAnthropic();
  assert.equal((await worker.fetch(post({ messages: [{ role: 'user', content: 'hi' }] }, 'https://evil.example'), env)).status, 403);
  assert.equal((await worker.fetch(new Request('https://relay.test/', { method: 'GET', headers: { origin: ORIGIN } }), env)).status, 405);
  assert.equal((await worker.fetch(post({ messages: [{ role: 'user', content: 'hi' }] }), { ALLOWED_ORIGINS: ORIGIN })).status, 503);
  assert.equal(calls.length, 0);
});

test('relay rejects bad or oversized conversations', async () => {
  const { default: worker, checkMessages } = await load();
  const calls = stubAnthropic();
  assert.equal((await worker.fetch(post('not json'), env)).status, 400);
  assert.equal((await worker.fetch(post({ messages: [{ role: 'assistant', content: [] }] }), env)).status, 400);
  assert.equal((await worker.fetch(post({ messages: [{ role: 'user', content: 'x'.repeat(2001) }] }), env)).status, 400);
  assert.equal((await worker.fetch(post('x'.repeat(30000)), env)).status, 413);
  const longAnswer = [{ role: 'user', content: 'a' }, { role: 'assistant', content: [{ type: 'text', text: 'x'.repeat(9000) }] }, { role: 'user', content: 'b' }];
  assert.equal((await worker.fetch(post({ messages: longAnswer }), env)).status, 400);
  const toolBlock = [{ role: 'user', content: 'a' }, { role: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'x', input: {} }] }, { role: 'user', content: 'b' }];
  assert.equal((await worker.fetch(post({ messages: toolBlock }), env)).status, 400);
  const tooMany = Array.from({ length: 13 }, (_, i) => i % 2 ? { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } : { role: 'user', content: 'q' });
  assert.equal((await worker.fetch(post({ messages: tooMany }), env)).status, 400);
  assert.ok(checkMessages([{ role: 'user', content: 'a' }, { role: 'assistant', content: [] }, { role: 'user', content: 'b' }]));
  assert.ok(!checkMessages([{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }]));
  assert.equal(calls.length, 0);
});

test('relay rate-limits a busy visitor', async () => {
  const { default: worker } = await load();
  const calls = stubAnthropic();
  const limited = { ...env, RATE_LIMITER: { limit: async () => ({ success: false }) } };
  assert.equal((await worker.fetch(post({ messages: [{ role: 'user', content: 'hi' }] }), limited)).status, 429);
  assert.equal(calls.length, 0);
});

test('relay fails closed without a rate limiter and accepts only text in earlier answers', async () => {
  const { default: worker, checkMessages } = await load();
  const calls = stubAnthropic();
  const noLimiter = { ALLOWED_ORIGINS: ORIGIN, ANTHROPIC_API_KEY: 'test-key-not-real' };
  assert.equal((await worker.fetch(post({ messages: [{ role: 'user', content: 'hi' }] }), noLimiter)).status, 503);
  assert.equal(calls.length, 0);
  assert.ok(!checkMessages([{ role: 'user', content: 'a' }, { role: 'assistant', content: [{ type: 'thinking', thinking: 'x' }] }, { role: 'user', content: 'b' }]));
  assert.ok(!checkMessages([{ role: 'user', content: 'a' }, { role: 'assistant', content: [{ type: 'text' }] }, { role: 'user', content: 'b' }]));
});

test('relay hides Anthropic error details', async () => {
  const { default: worker } = await load();
  global.fetch = async () => new Response(JSON.stringify({ error: { type: 'billing_error', message: 'Your credit balance is too low' } }), { status: 400 });
  const res = await worker.fetch(post({ messages: [{ role: 'user', content: 'hi' }] }), env);
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: 'unavailable' });
  global.fetch = async () => new Response('{"error":{"type":"rate_limit_error"}}', { status: 429 });
  assert.equal((await worker.fetch(post({ messages: [{ role: 'user', content: 'hi' }] }), env)).status, 429);
});
