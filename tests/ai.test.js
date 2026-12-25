import test from 'node:test';
import assert from 'node:assert/strict';
import { generatePlan, validate, sse } from '../lib/ai.js';
const plan = { topic: 'SQL', level: 'beginner', summary: 'Learn SQL.', steps: Array.from({ length: 3 }, () => ({ title: 'Learn', searchQuery: 'SQL tutorial', goal: 'Practice' })) };
function response(text) {
  const frame = `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20 } })}\r\n\r\n`;
  const bytes = new TextEncoder().encode(frame);
  return new Response(new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); c.close(); } }));
}
test('validates nested fields, counts, enums and unknown properties', () => {
  assert.equal(validate(plan), plan);
  for (const bad of [{ ...plan, extra: true }, { ...plan, steps: [] }, { ...plan, level: 'expert' }, { ...plan, steps: [{ title: '', searchQuery: 'x', goal: 'y' }, ...plan.steps.slice(1)] }]) assert.throws(() => validate(bad));
});
test('fragmented SSE decodes Unicode and rejects incomplete frames', async () => {
  const events = []; for await (const e of sse(response('हिन्दी').body)) events.push(e);
  assert.equal(events[0].candidates[0].content.parts[0].text, 'हिन्दी');
  await assert.rejects(async () => { for await (const e of sse(new Response('data: {}').body)) void e; });
});
test('streams, retries once and sends validation error', async () => {
  const requests = []; const chunks = [];
  const result = await generatePlan({ topic: 'SQL', key: 'test', onChunk: x => chunks.push(x), fetcher: async (_, options) => { requests.push(JSON.parse(options.body)); return response(requests.length === 1 ? '{"topic":"SQL"}' : JSON.stringify(plan)); } });
  assert.equal(result.attempts.length, 2); assert.equal(result.attempts[0].valid, false); assert.ok(chunks.length);
  assert.match(requests[1].contents[0].parts[0].text, /\$\.level: required/);
});
test('stops after second invalid reply; does not retry HTTP errors', async () => {
  let count = 0;
  await assert.rejects(generatePlan({ topic: 'SQL', key: 'test', fetcher: async () => { count++; return response('no'); } }), /after one retry/); assert.equal(count, 2);
  count = 0;
  await assert.rejects(generatePlan({ topic: 'SQL', key: 'test', fetcher: async () => { count++; return new Response('', { status: 429 }); } }), /429/); assert.equal(count, 1);
});
