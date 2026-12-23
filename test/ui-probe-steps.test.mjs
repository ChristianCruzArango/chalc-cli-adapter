// Spec 049 (sondas de interfaz), A3 — cada paso y cada comprobación, en órdenes del navegador (R2). La pestaña es
// de mentira: contesta lo que se le dice y apunta lo que se le pide.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESS_KEYS } from '../catalog/gate/lib/flowshape.mjs';
import { inPage } from '../catalog/probe/lib/page.mjs';
import { goTo, runCheck, runStep, targetUrl } from '../catalog/probe/lib/flowsteps.mjs';
import { clip, until, within } from '../catalog/probe/lib/wait.mjs';

const FAST = { timeoutMs: 60, loadMs: 60, pollMs: 1, base: 'http://localhost:3000/clientes/nuevo' };
// Para lo que SÍ se cumple tras varias preguntas: acaba en cuanto cumple, y en Windows cada pausa dura unos 15 ms.
const AMPLE = { ...FAST, timeoutMs: 5000, loadMs: 5000 };
// `answers`: lo que devuelve cada evaluación, en orden; la última se repite. Un Error se lanza.
function fakeTab(answers = [], { navigation = {}, sends = {} } = {}) {
  const calls = [];
  let turn = 0;
  return {
    calls,
    async send(method, params) {
      calls.push([method, params]);
      if (sends[method]) return sends[method](params);
      if (method === 'Page.navigate') return navigation;
      if (method !== 'Runtime.evaluate') return {};
      const answer = answers[Math.min(turn++, answers.length - 1)];
      if (answer instanceof Error) throw answer;
      return answer?.exceptionDetails ? answer : { result: { value: answer } };
    }
  };
}
const look = (extra = {}) => ({ count: 1, visible: true, text: '', value: '', ...extra });
const asked = (tab) => tab.calls.filter(([method]) => method === 'Runtime.evaluate').map(([, params]) => params);

// ── esperar ───────────────────────────────────────────────────────────────────────────────────────
test('R2: within devuelve lo que llega a tiempo, y vence diciendo cuánto esperó', async () => {
  assert.equal(await within(Promise.resolve(7), 50), 7);
  await assert.rejects(within(Promise.reject(new Error('roto')), 50), /^Error: roto$/);
  await assert.rejects(within(new Promise(() => {}), 20), /^Error: no response in 20 ms$/);
});

test('R2: until repite hasta que se cumple, y al vencer devuelve lo último que vio', async () => {
  let turns = 0;
  assert.deepEqual(await until(async () => ({ ok: (turns += 1) === 3, turns }), { timeoutMs: 1000, pollMs: 1 }), { ok: true, turns: 3 });
  assert.equal(turns, 3, 'no sigue después de cumplirse');
  assert.deepEqual(await until(async () => ({ ok: false, actual: 'aún no' }), { timeoutMs: 20, pollMs: 1 }), { ok: false, actual: 'aún no' });
  assert.deepEqual(await until(() => new Promise(() => {}), { timeoutMs: 20, pollMs: 1 }), { ok: false, actual: 'no response in 20 ms' });
  let failed = false;
  const flaky = async () => { if (!failed) { failed = true; throw new Error('Execution context was destroyed.'); } return { ok: true }; };
  assert.deepEqual(await until(flaky, { timeoutMs: 1000, pollMs: 1 }), { ok: true }, 'una navegación a medias no es un fallo');
  assert.deepEqual(await until(async () => { throw new Error('siempre\nen todas'); }, { timeoutMs: 20, pollMs: 1 }), { ok: false, actual: 'siempre' });
});

test('R2: until deja de preguntar cuando vence', async () => {
  let turns = 0;
  await until(async () => { turns += 1; return { ok: false }; }, { timeoutMs: 15, pollMs: 1 });
  const atEnd = turns;
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.ok(turns <= atEnd + 1, `${turns} frente a ${atEnd}`);
});

test('R2: lo que viene de la página se recorta y pierde los caracteres de control', () => {
  assert.equal(clip('x'.repeat(200)), 'x'.repeat(200));
  assert.equal(clip('x'.repeat(201)), `${'x'.repeat(200)}…`);
  assert.equal(clip('a\u001b[31mb\u0007\u009bc\nd'), 'a [31mb c d');
  assert.equal(clip(undefined), '');
  assert.equal(clip(0), '0');
});

// ── pasos ─────────────────────────────────────────────────────────────────────────────────────────
test('R2: click pulsa de verdad, con el ratón, en el centro de lo que se ve', async () => {
  const tab = fakeTab([{ problem: 'not found' }, { problem: '', x: 60, y: 40 }]);
  assert.equal(await runStep(tab, { click: '#a' }, AMPLE), null);
  assert.deepEqual(asked(tab)[0], { expression: inPage('aim', '#a'), returnByValue: true });
  assert.deepEqual(tab.calls.slice(2), [
    ['Input.dispatchMouseEvent', { type: 'mouseMoved', x: 60, y: 40, button: 'none', clickCount: 0 }],
    ['Input.dispatchMouseEvent', { type: 'mousePressed', x: 60, y: 40, button: 'left', clickCount: 1 }],
    ['Input.dispatchMouseEvent', { type: 'mouseReleased', x: 60, y: 40, button: 'left', clickCount: 1 }]
  ]);
});

test('R2: lo que no se puede pulsar no se pulsa, y se dice por qué', async () => {
  const tab = fakeTab([{ problem: 'covered by <div>', x: 1, y: 1 }]);
  assert.deepEqual(await runStep(tab, { click: '#a' }, FAST), { what: 'click #a', expected: 'clickable', actual: 'covered by <div>' });
  assert.equal(tab.calls.some(([method]) => method === 'Input.dispatchMouseEvent'), false);
  const stuck = fakeTab([{ problem: '', x: 1, y: 1 }], { sends: { 'Input.dispatchMouseEvent': () => new Promise(() => {}) } });
  assert.deepEqual(await runStep(stuck, { click: '#a' }, FAST), { what: 'click #a', expected: 'clickable', actual: 'no response in 60 ms' });
});

test('R2: fill escribe el valor, y si no puede dice por qué', async () => {
  const tab = fakeTab(['not found', '']);
  assert.equal(await runStep(tab, { fill: '#a', value: 'Ana "x"' }, AMPLE), null);
  assert.deepEqual(asked(tab).map((p) => p.expression), [inPage('fill', '#a', 'Ana "x"'), inPage('fill', '#a', 'Ana "x"')]);
  assert.deepEqual(await runStep(fakeTab(['not editable']), { fill: '#a', value: 'x' }, FAST), { what: 'fill #a', expected: 'editable', actual: 'not editable' });
});

test('R2: wait espera a que se VEA, no solo a que exista', async () => {
  const tab = fakeTab([look({ count: 0, visible: false }), look({ visible: false }), look()]);
  assert.equal(await runStep(tab, { wait: '#a' }, AMPLE), null);
  assert.equal(asked(tab).length, 3);
  assert.equal(asked(tab)[0].expression, inPage('look', '#a'));
  assert.deepEqual(await runStep(fakeTab([look({ count: 0, visible: false })]), { wait: '#a' }, FAST), { what: 'wait #a', expected: 'visible', actual: 'not found' });
  assert.deepEqual(await runStep(fakeTab([look({ visible: false })]), { wait: '#a' }, FAST), { what: 'wait #a', expected: 'visible', actual: 'not visible' });
});

test('R2: press baja y sube la tecla; Enter lleva su texto para que envíe el formulario', async () => {
  const tab = fakeTab();
  assert.equal(await runStep(tab, { press: 'Enter' }, AMPLE), null);
  const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
  assert.deepEqual(tab.calls, [['Input.dispatchKeyEvent', { type: 'keyDown', ...key, text: '\r' }], ['Input.dispatchKeyEvent', { type: 'keyUp', ...key }]]);
  const codes = {};
  for (const press of PRESS_KEYS) {
    const each = fakeTab();
    assert.equal(await runStep(each, { press }, AMPLE), null, press);
    const [[, down], [, up]] = each.calls;
    assert.deepEqual([down.type, up.type, 'text' in up], [down.text ? 'keyDown' : 'rawKeyDown', 'keyUp', false], press);
    codes[press] = [down.key, down.code, down.windowsVirtualKeyCode, down.text];
  }
  assert.deepEqual(codes, {
    Enter: ['Enter', 'Enter', 13, '\r'], Tab: ['Tab', 'Tab', 9, undefined], Escape: ['Escape', 'Escape', 27, undefined], Space: [' ', 'Space', 32, ' '], Backspace: ['Backspace', 'Backspace', 8, undefined], Delete: ['Delete', 'Delete', 46, undefined],
    ArrowUp: ['ArrowUp', 'ArrowUp', 38, undefined], ArrowDown: ['ArrowDown', 'ArrowDown', 40, undefined], ArrowLeft: ['ArrowLeft', 'ArrowLeft', 37, undefined], ArrowRight: ['ArrowRight', 'ArrowRight', 39, undefined],
    Home: ['Home', 'Home', 36, undefined], End: ['End', 'End', 35, undefined], PageUp: ['PageUp', 'PageUp', 33, undefined], PageDown: ['PageDown', 'PageDown', 34, undefined]
  });
  const broken = fakeTab([], { sends: { 'Input.dispatchKeyEvent': async () => { throw new Error('sin foco'); } } });
  assert.deepEqual(await runStep(broken, { press: 'Tab' }, FAST), { what: 'press Tab', expected: 'pressed', actual: 'sin foco' });
});

test('R2: goto navega, también con una ruta relativa a la dirección de la sonda', async () => {
  assert.equal(targetUrl('/clientes?x=1', FAST.base), 'http://localhost:3000/clientes?x=1');
  assert.equal(targetUrl('https://example.com/a', FAST.base), 'https://example.com/a');
  assert.equal(targetUrl('/a', 'no es una url'), '/a');
  const tab = fakeTab(['loading', 'interactive', 'complete']);
  assert.equal(await runStep(tab, { goto: '/clientes' }, AMPLE), null);
  const ready = ['Runtime.evaluate', { expression: inPage('progress'), returnByValue: true }];
  assert.deepEqual(tab.calls, [['Page.navigate', { url: 'http://localhost:3000/clientes' }], ready, ready, ready], 'se pregunta a la página hasta que cargó');
});

test('R2: una página que no carga, o que no termina, se dice con su dirección', async () => {
  const url = 'http://localhost:9/x';
  assert.deepEqual(await goTo(fakeTab([], { navigation: { errorText: 'net::ERR_CONNECTION_REFUSED' } }), url, { timeoutMs: 60, pollMs: 1 }), { what: `goto ${url}`, expected: 'loaded', actual: 'net::ERR_CONNECTION_REFUSED' });
  assert.deepEqual(await goTo(fakeTab(['loading']), url, { timeoutMs: 30, pollMs: 1 }), { what: `goto ${url}`, expected: 'loaded', actual: 'loading' });
  assert.deepEqual(await goTo(fakeTab([], { sends: { 'Page.navigate': () => new Promise(() => {}) } }), url, { timeoutMs: 30, pollMs: 1 }), { what: `goto ${url}`, expected: 'loaded', actual: 'no response in 30 ms' });
  assert.deepEqual(await goTo(fakeTab([], { sends: { 'Page.navigate': async () => { throw new Error('session closed'); } } }), url, { timeoutMs: 60, pollMs: 1 }), { what: `goto ${url}`, expected: 'loaded', actual: 'session closed' });
});

test('R2: un error dentro de la página se dice con su primera línea', async () => {
  const thrown = { exceptionDetails: { text: 'Uncaught', exception: { description: "SyntaxError: '<<' is not a valid selector.\n    at look" } } };
  assert.deepEqual(await runStep(fakeTab([thrown]), { wait: '<<' }, FAST), { what: 'wait <<', expected: 'visible', actual: "SyntaxError: '<<' is not a valid selector." });
  assert.equal((await runStep(fakeTab([{ exceptionDetails: { text: 'Uncaught' } }]), { wait: '#a' }, FAST)).actual, 'Uncaught');
});

// ── comprobaciones ────────────────────────────────────────────────────────────────────────────────
const checked = (check, ...answers) => runCheck(fakeTab(answers), check, FAST);

test('R2: text exige verlo, y compara sin importar los espacios', async () => {
  const seen = look({ text: 'Cliente Guardado' });
  assert.equal(await checked({ text: '#a', contains: 'Guardado' }, seen), null);
  assert.equal(await checked({ text: '#a', equals: ' Cliente\n Guardado ' }, seen), null);
  assert.equal(await checked({ text: '#a', contains: 'Cliente  Guardado' }, seen), null);
  assert.equal(await checked({ text: '#a', equals: '' }, look()), null);
  assert.deepEqual(await checked({ text: '#a', equals: 'Guardado' }, seen), { what: 'text #a', expected: 'Guardado', actual: 'Cliente Guardado' });
  assert.deepEqual(await checked({ text: '#a', contains: 'guardado' }, seen), { what: 'text #a', expected: 'guardado', actual: 'Cliente Guardado' });
  assert.deepEqual(await checked({ text: '#a', contains: 'Guardado' }, { ...seen, visible: false }), { what: 'text #a', expected: 'Guardado', actual: 'not visible' });
  assert.deepEqual(await checked({ text: '#a', contains: 'x' }, look({ count: 0, visible: false })), { what: 'text #a', expected: 'x', actual: 'not found' });
  assert.equal((await checked({ text: '#a', contains: 'x' }, look({ text: 'y'.repeat(5000) }))).actual.length, 201);
});

test('R2: visible y hidden', async () => {
  assert.equal(await checked({ visible: '#a' }, look()), null);
  assert.deepEqual(await checked({ visible: '#a' }, look({ visible: false })), { what: 'visible #a', expected: 'visible', actual: 'not visible' });
  assert.deepEqual(await checked({ visible: '#a' }, look({ count: 0, visible: false })), { what: 'visible #a', expected: 'visible', actual: 'not found' });
  assert.equal(await checked({ hidden: '#a' }, look({ visible: false })), null);
  assert.equal(await checked({ hidden: '#a' }, look({ count: 0, visible: false })), null, 'lo que no está tampoco se ve');
  assert.deepEqual(await checked({ hidden: '#a' }, look()), { what: 'hidden #a', expected: 'hidden', actual: 'visible' });
});

test('R2: value exacto, count numérico y url por fragmento', async () => {
  assert.equal(await checked({ value: '#a', equals: 'Ana' }, look({ value: 'Ana', visible: false })), null, 'el valor no exige verse');
  assert.deepEqual(await checked({ value: '#a', equals: 'Ana' }, look({ value: 'Ana ' })), { what: 'value #a', expected: 'Ana', actual: 'Ana ' });
  assert.deepEqual(await checked({ value: '#a', equals: '' }, look({ count: 0 })), { what: 'value #a', expected: '', actual: 'not found' });
  assert.equal(await checked({ count: 'li', equals: 0 }, look({ count: 0 })), null);
  assert.deepEqual(await checked({ count: 'li', equals: 3 }, look({ count: 2 })), { what: 'count li', expected: 3, actual: 2 });
  const tab = fakeTab(['http://localhost/clientes/nuevo', 'http://localhost/clientes?ok=1']);
  assert.equal(await runCheck(tab, { url: '/clientes?ok' }, AMPLE), null, 'espera a que cambie');
  assert.equal(asked(tab)[0].expression, inPage('address'));
  assert.deepEqual(await checked({ url: '/pagos' }, 'http://localhost/clientes'), { what: 'url', expected: '/pagos', actual: 'http://localhost/clientes' });
});

test('R2: fill pasa a la página el permiso de escribir fuera solo cuando se aceptaron páginas de fuera', async () => {
  const closed = fakeTab(['']);
  await runStep(closed, { fill: '#a', value: 'x' }, { ...AMPLE, allowRemote: false });
  assert.deepEqual(asked(closed).map((p) => p.expression), [inPage('fill', '#a', 'x')]);
  const open = fakeTab(['']);
  await runStep(open, { fill: '#a', value: 'x' }, { ...AMPLE, allowRemote: true });
  assert.deepEqual(asked(open).map((p) => p.expression), [inPage('fill', '#a', 'x', true)]);
  assert.deepEqual(await runStep(fakeTab(['left this machine']), { fill: '#a', value: 'x' }, FAST), { what: 'fill #a', expected: 'editable', actual: 'left this machine' });
});
