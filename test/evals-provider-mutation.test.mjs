// Spec 044, R52 y R53 (brief 44). Refuerzo de la petición al proveedor: qué se envía, qué se acepta como
// respuesta y cómo se corta. `fetch` está sustituido: no sale nada de la máquina ni hay IA.

import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { askProvider } from '../catalog/evals/lib/providerclient.mjs';
import { readProvider } from '../catalog/evals/lib/providerconfig.mjs';
import { KEY, userHome } from './helpers/evals-tools.mjs';

const LONG = 60_000;
const OPTIONS = { prompt: 'hola', timeoutMs: LONG, delays: [1, 1] };
const provider = (extra = {}) => ({ id: 'openai', kind: 'openai', model: 'm-1', baseURL: 'https://ia.example/v1', apiKey: KEY, ...extra });
const anthropic = provider({ id: 'anthropic', kind: 'anthropic' });
const openaiBody = (content, extra = {}) => ({ choices: [{ message: { content }, finish_reason: 'stop' }], ...extra });

/** Sustituye `fetch`: `reply(n)` da la respuesta de la llamada `n` (un `Response` o el JSON de un 200). */
function stubFetch(t, reply) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, ...init, body: JSON.parse(init.body) });
    const answer = await reply(calls.length, init);
    return answer instanceof Response ? answer : new Response(JSON.stringify(answer));
  });
  return calls;
}

async function answerTo(t, data, who = provider(), extra = {}) {
  stubFetch(t, () => data);
  return askProvider(who, { ...OPTIONS, ...extra });
}

// ── Lo que se envía ───────────────────────────────────────────────────────────────────────────────
test('R52: solo a OpenRouter se le pide el coste, y a Google la mitad del tope de salida', async (t) => {
  const calls = stubFetch(t, () => openaiBody('ok'));
  for (const id of ['openrouter', 'openai', 'google', 'ollama']) await askProvider(provider({ id }), OPTIONS);
  const [router, openai, google, ollama] = calls.map((call) => call.body);
  assert.deepEqual(router.usage, { include: true });
  for (const body of [openai, google, ollama]) assert.deepEqual(Object.keys(body).sort(), ['max_tokens', 'messages', 'model']);
  assert.equal(google.max_tokens * 2, openai.max_tokens);
  assert.deepEqual([router.max_tokens, ollama.max_tokens], [openai.max_tokens, openai.max_tokens]);
});

test('R52, R53: la petición es JSON, no sigue redirecciones y sin key no manda autorización', async (t) => {
  const calls = stubFetch(t, () => openaiBody('ok'));
  await askProvider(provider({ id: 'ollama', apiKey: '' }), OPTIONS);
  const [{ headers, method, redirect }] = calls;
  assert.deepEqual([method, redirect], ['POST', 'error']);
  assert.deepEqual(headers, { 'content-type': 'application/json', accept: 'application/json' });
});

test('R52: a Anthropic le llegan el modelo, el prompt y la versión de su API', async (t) => {
  const calls = stubFetch(t, () => ({ content: [{ text: 'ok' }] }));
  await askProvider(anthropic, OPTIONS);
  assert.equal(calls[0].body.model, 'm-1');
  assert.ok(calls[0].body.max_tokens > 0);
  assert.deepEqual(calls[0].body.messages, [{ role: 'user', content: 'hola' }]);
  assert.match(calls[0].headers['anthropic-version'], /^\d{4}-\d{2}-\d{2}$/);
});

// ── Lo que se acepta ──────────────────────────────────────────────────────────────────────────────
test('R52: de Anthropic se juntan los bloques de texto y se ignoran los demás', async (t) => {
  const content = [{ type: 'text', text: 'uno ' }, { type: 'thinking' }, null, { type: 'x', text: 5 }, { type: 'text', text: 'dos' }];
  assert.equal((await answerTo(t, { content }, anthropic)).output, 'uno dos');
});

test('R53: una respuesta cortada de Anthropic no se usa aunque traiga texto', async (t) => {
  const res = await answerTo(t, { content: [{ text: '{"a":' }], stop_reason: 'max_tokens' }, anthropic);
  assert.deepEqual([res.status, res.detail, res.output], ['env-error', 'provider-truncated', undefined]);
});

for (const [name, data, who] of [
  ['null', null], ['null de Anthropic', null, anthropic], ['una elección sin mensaje', { choices: [{ finish_reason: 'stop' }] }],
  ['solo espacios', openaiBody(' \n\t ')], ['contenido de Anthropic que no es lista', { content: 'texto' }, anthropic],
  ['lista vacía de Anthropic', { content: [] }, anthropic], ['bloques sin texto', { content: [{ type: 'tool_use' }] }, anthropic]
]) {
  test(`R53: respuesta inservible (${name}) es ilegible, no un fallo de red`, async (t) => {
    const res = await answerTo(t, data, who);
    assert.deepEqual([res.status, res.detail], ['env-error', 'provider-reply']);
  });
}

test('R53: lo que no es JSON, o llega sin cuerpo, es ilegible', async (t) => {
  assert.equal((await answerTo(t, new Response('<html>'))).detail, 'provider-reply');
  assert.equal((await answerTo(t, new Response(null))).detail, 'provider-reply');
});

test('R52: un coste de 0 es 0; negativo, infinito o de otro tipo es desconocido', async (t) => {
  const costOf = async (raw) => {
    const text = `{"choices":[{"message":{"content":"ok"}}],"usage":{"cost":${raw}}}`;
    const res = await answerTo(t, new Response(text));
    assert.equal(res.output, 'ok');
    return res.costUsd;
  };
  assert.equal(await costOf('0'), 0);
  assert.equal(await costOf('0.5'), 0.5);
  for (const raw of ['-0.5', '1e999', '"0.5"', 'true', '[1]', 'null']) assert.equal(await costOf(raw), null, raw);
});

test('R52: si la respuesta no sirve, lo que ya costó se conserva', async (t) => {
  const usage = { cost: 0.25 };
  assert.equal((await answerTo(t, { ...openaiBody(''), usage })).costUsd, 0.25);
  const cut = await answerTo(t, { choices: [{ message: { content: 'x' }, finish_reason: 'length' }], usage });
  assert.deepEqual([cut.detail, cut.costUsd], ['provider-truncated', 0.25]);
});

test('R53: el tope de tamaño cuenta bytes de todos los trozos y admite justo el tope', async (t) => {
  const text = JSON.stringify(openaiBody('ñ'.repeat(50)));
  const bytes = Buffer.from(text);
  const chunked = () => new Response(new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 7) controller.enqueue(new Uint8Array(bytes.subarray(i, i + 7)));
      controller.close();
    }
  }));
  assert.equal((await answerTo(t, chunked(), provider(), { maxBytes: bytes.length })).output, 'ñ'.repeat(50));
  assert.equal((await answerTo(t, chunked(), provider(), { maxBytes: bytes.length - 1 })).detail, 'provider-too-large');
});

// ── Cortes y reintentos ───────────────────────────────────────────────────────────────────────────
test('R53: un error sin cuerpo se cuenta por su código, no como fallo de red', async (t) => {
  assert.equal((await answerTo(t, new Response(null, { status: 400 }))).detail, 'provider-http-400');
});

test('R53: el cuerpo de un error se descarta sin leerlo', async (t) => {
  let cancelled = 0;
  const body = new ReadableStream({ cancel() { cancelled += 1; } });
  assert.equal((await answerTo(t, new Response(body, { status: 400 }))).detail, 'provider-http-400');
  assert.equal(cancelled, 1);
});

test('R53: sin indicar esperas también reintenta un fallo pasajero', async (t) => {
  const calls = stubFetch(t, (n) => (n === 1 ? new Response('', { status: 503 }) : openaiBody('ya')));
  assert.equal((await askProvider(provider(), { prompt: 'hola', timeoutMs: LONG })).output, 'ya');
  assert.equal(calls.length, 2);
});

test('R53: cancelar mientras espera para reintentar corta la espera y no vuelve a preguntar', async (t) => {
  const ac = new AbortController();
  const calls = stubFetch(t, () => { setImmediate(() => ac.abort()); return new Response('', { status: 503 }); });
  const res = await askProvider(provider(), { ...OPTIONS, delays: [LONG, LONG], signal: ac.signal });
  assert.equal(res.detail, 'cancelled');
  assert.equal(calls.length, 1);
});

test('R53: si ya estaba cancelada al empezar la espera, no espera ni vuelve a preguntar', async (t) => {
  const ac = new AbortController();
  const calls = stubFetch(t, () => { ac.abort(); return new Response(null, { status: 503 }); });
  const res = await askProvider(provider(), { ...OPTIONS, delays: [LONG, LONG], signal: ac.signal });
  assert.equal(res.detail, 'cancelled');
  assert.equal(calls.length, 1);
});

test('R53: una respuesta que llega después de cancelar no se da por buena', async (t) => {
  const ac = new AbortController();
  stubFetch(t, () => { ac.abort(); return openaiBody('tarde'); });
  const res = await askProvider(provider(), { ...OPTIONS, signal: ac.signal });
  assert.deepEqual([res.detail, res.output], ['cancelled', undefined]);
});

test('R53: al terminar no quedan escuchas en la señal de quien llama ni en la de la petición', async (t) => {
  const ac = new AbortController();
  let inner;
  stubFetch(t, (n, init) => { inner = init.signal; return n < 3 ? new Response(null, { status: 503 }) : openaiBody('ok'); });
  assert.equal((await askProvider(provider(), { ...OPTIONS, signal: ac.signal })).output, 'ok');
  assert.equal(getEventListeners(ac.signal, 'abort').length, 0);
  assert.equal(getEventListeners(inner, 'abort').length, 0);
});

// ── Configuración ─────────────────────────────────────────────────────────────────────────────────
test('R53: al elegir otro proveedor por entorno no se le manda la key, el modelo ni la URL del guardado', async (t) => {
  const saved = { provider: 'openrouter', apiKey: KEY, model: 'acme/x', baseURL: 'https://proxy.example/v1' };
  const env = { CHALC_HOME: await userHome(t, saved), CHALC_PROVIDER: 'openai' };
  assert.equal((await readProvider({ env })).status, 'no-key');
  const other = await readProvider({ env: { ...env, CHALC_API_KEY: 'otra-key' } });
  assert.deepEqual([other.apiKey, other.host], ['otra-key', 'api.openai.com']);
  assert.notEqual(other.model, 'acme/x');
  const same = await readProvider({ env: { ...env, CHALC_PROVIDER: 'openrouter' } });
  assert.deepEqual([same.apiKey, same.model, same.host], [KEY, 'acme/x', 'proxy.example']);
});
