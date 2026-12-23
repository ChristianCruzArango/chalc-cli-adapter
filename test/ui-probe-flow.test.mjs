// Spec 049 (sondas de interfaz), A4 — un flujo entero (R2): abre su pestaña, da los pasos, comprueba y captura.
// Nunca lanza: lo que sale mal es una diferencia, con su captura.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runFlow } from '../catalog/probe/lib/flow.mjs';

const PROBE = { name: 'guardar', req: 'R2', url: 'http://localhost:3000/nuevo', steps: [{ fill: '#nombre', value: 'Ana' }, { click: '#ok' }], expect: [{ visible: '#aviso' }, { url: '/nuevo' }] };
const QUICK = { stepMs: 40, pollMs: 1 };
const BASE = {
  'Target.createBrowserContext': { browserContextId: 'C' }, 'Target.createTarget': { targetId: 'T' }, 'Target.attachToTarget': { sessionId: 'S' },
  'Page.navigate': {}, 'Page.captureScreenshot': { data: Buffer.from('PNG').toString('base64') }
};
// `page` responde por la función de la página que se llama: progress, fill, aim, look o address.
function fakeSession({ page = {}, results = {} } = {}) {
  const calls = [];
  const answers = { progress: 'complete', fill: '', aim: { problem: '', x: 1, y: 2 }, look: { count: 1, visible: true, text: '', value: '' }, address: PROBE.url, ...page };
  return {
    calls, methods: () => calls.map(([method]) => method),
    async send(method, params, sessionId) {
      calls.push([method, params, sessionId]);
      const given = { ...BASE, ...results }[method];
      if (typeof given === 'function') return given(params);
      if (method !== 'Runtime.evaluate') return given || {};
      return { result: { value: answers[/return (\w+)\([^\n]*\);\n\}\)\(\)$/.exec(params.expression)[1]] } };
    }
  };
}
const never = () => new Promise(() => {});
const broken = (message) => async () => { throw new Error(message); };

test('R2: un flujo que cumple: su contexto propio, los pasos en orden, las comprobaciones, la captura y a cerrar', async () => {
  const session = fakeSession();
  const out = await runFlow(session, PROBE, QUICK);
  assert.deepEqual(out, { name: 'guardar', kind: 'ui', req: 'R2', ok: true, mismatches: [], screenshot: Buffer.from('PNG') });
  assert.deepEqual(session.methods(), [
    'Target.createBrowserContext', 'Target.createTarget', 'Target.attachToTarget', 'Page.enable', 'Emulation.setDeviceMetricsOverride',
    'Page.navigate', 'Runtime.evaluate', 'Runtime.evaluate', 'Runtime.evaluate', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent',
    'Runtime.evaluate', 'Runtime.evaluate', 'Page.captureScreenshot', 'Target.disposeBrowserContext']);
  assert.deepEqual(session.calls[1], ['Target.createTarget', { url: 'about:blank', browserContextId: 'C' }, undefined]);
  assert.deepEqual(session.calls[2], ['Target.attachToTarget', { targetId: 'T', flatten: true }, undefined]);
  assert.deepEqual(session.calls[4], ['Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }, 'S']);
  assert.ok(session.calls.slice(3, 15).every(([, , id]) => id === 'S'), 'todo lo de la página va a su pestaña');
  assert.deepEqual(session.calls.at(-1), ['Target.disposeBrowserContext', { browserContextId: 'C' }, undefined]);
});

test('R2: al primer paso que falla se para, dice cuál era, no comprueba nada más y captura igual', async () => {
  const session = fakeSession({ page: { fill: 'not found' } });
  const out = await runFlow(session, PROBE, QUICK);
  assert.deepEqual([out.ok, out.mismatches, out.screenshot], [false, [{ what: 'step 1: fill #nombre', expected: 'editable', actual: 'not found' }], Buffer.from('PNG')]);
  assert.equal(session.methods().includes('Input.dispatchMouseEvent'), false, 'el click no se da');
  const second = await runFlow(fakeSession({ page: { aim: { problem: 'disabled' } } }), PROBE, QUICK);
  assert.deepEqual(second.mismatches, [{ what: 'step 2: click #ok', expected: 'clickable', actual: 'disabled' }]);
});

test('R2: las comprobaciones se hacen todas, y cada una que falla se dice', async () => {
  const out = await runFlow(fakeSession({ page: { look: { count: 0, visible: false, text: '', value: '' }, address: 'http://localhost:3000/otra' } }), PROBE, QUICK);
  assert.deepEqual([out.ok, out.mismatches], [false, [{ what: 'visible #aviso', expected: 'visible', actual: 'not found' }, { what: 'url', expected: '/nuevo', actual: 'http://localhost:3000/otra' }]]);
});

test('R2: si la página no carga no se da ningún paso, y se captura lo que haya', async () => {
  const session = fakeSession({ results: { 'Page.navigate': { errorText: 'net::ERR_CONNECTION_REFUSED' } } });
  const out = await runFlow(session, PROBE, QUICK);
  assert.deepEqual(out.mismatches, [{ what: `goto ${PROBE.url}`, expected: 'loaded', actual: 'net::ERR_CONNECTION_REFUSED' }]);
  assert.equal(session.methods().includes('Runtime.evaluate'), false);
  assert.deepEqual(out.screenshot, Buffer.from('PNG'));
});

test('R2: un navegador que no abre la pestaña es una diferencia, sin captura; nunca una excepción', async () => {
  const out = await runFlow(fakeSession({ results: { 'Target.createTarget': broken('session closed') } }), PROBE, QUICK);
  assert.deepEqual(out, { name: 'guardar', kind: 'ui', req: 'R2', ok: false, mismatches: [{ what: 'browser', expected: 'response', actual: 'session closed' }], screenshot: null });
  const hung = await runFlow(fakeSession({ results: { 'Target.createBrowserContext': never } }), PROBE, { ...QUICK, timeoutMs: 30 });
  assert.deepEqual(hung.mismatches, [{ what: 'browser', expected: 'response', actual: 'no response in 30 ms' }]);
});

test('R2: sin captura el resultado de la sonda no cambia, y cerrar mal tampoco', async () => {
  for (const shot of [broken('sin imagen'), never, {}]) {
    const out = await runFlow(fakeSession({ results: { 'Page.captureScreenshot': shot, 'Target.disposeBrowserContext': broken('ya cerrado') } }), PROBE, { ...QUICK, shotMs: 20 });
    assert.deepEqual([out.ok, out.screenshot], [true, null]);
  }
});

test('R2: el plazo de la sonda corta el flujo aunque cada paso cumpla', async () => {
  let clock = 0;
  const now = () => clock;
  const slowFill = { 'Input.dispatchMouseEvent': () => { clock += 100; return {}; } };
  const out = await runFlow(fakeSession({ results: slowFill }), PROBE, { ...QUICK, timeoutMs: 250, now });
  assert.deepEqual([out.ok, out.mismatches], [false, [{ what: 'timeout', expected: 'end', actual: 'no end in 250 ms' }]]);
  clock = 0;
  const three = { ...PROBE, steps: [{ click: '#a' }, { fill: '#b', value: 'x' }] };
  const cut = fakeSession({ results: slowFill });
  assert.deepEqual((await runFlow(cut, three, { ...QUICK, timeoutMs: 300, now })).mismatches, [{ what: 'timeout', expected: 'end', actual: 'no end in 300 ms' }]);
  assert.equal(cut.calls.filter(([, params]) => params?.expression?.includes('return fill(')).length, 0, 'el paso siguiente no empieza');
});
