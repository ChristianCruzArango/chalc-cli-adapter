// Spec 049 (sondas de interfaz), A1 — el archivo de sondas acepta flujos de interfaz (R1): pasos y comprobaciones
// de listas CERRADAS, con sus campos exactos; lo que no encaja rechaza el archivo entero, con su porqué.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProbes } from '../catalog/probe/lib/probes.mjs';
import { PRESS_KEYS } from '../catalog/gate/lib/flowshape.mjs';

const URL_OK = 'http://localhost:3000/clientes/nuevo';
const FLOW = {
  name: 'guardar cliente', req: 'R2', url: URL_OK,
  steps: [{ fill: '#nombre', value: 'Ana' }, { click: 'button[type=submit]' }, { wait: '#aviso' }],
  expect: [{ text: '#aviso', contains: 'Guardado' }, { url: '/clientes' }]
};
const parse = (value) => parseProbes(JSON.stringify(value));
const flow = (changes) => parse({ ui: [{ ...FLOW, ...changes }] });
const refused = (problem) => ({ api: [], cli: [], ui: [], problem });
const without = (key) => { const { [key]: _gone, ...rest } = FLOW; return parse({ ui: [rest] }); };

test('R1: un archivo solo con sondas de interfaz es válido y se devuelve tal cual, con el nombre recortado', () => {
  assert.deepEqual(flow({ name: '  guardar cliente ' }), { api: [], cli: [], ui: [FLOW], problem: '' });
  assert.deepEqual(without('steps').ui[0].steps, [], 'sin pasos: se mira la página tal como carga');
});

test('R1: los tres tipos conviven; `req` se conserva en api y cli si viene, y si no, no aparece', () => {
  const out = parse({
    api: [{ name: 'a', req: 'R10', url: 'http://localhost/a', expect: { status: 200 } }, { name: 'b', url: 'http://localhost/b', expect: { status: 200 } }],
    cli: [{ name: 'c', req: 'R3', command: 'x', expect: { exit: 0 } }, { name: 'd', command: 'x', expect: { exit: 0 } }], ui: [FLOW]
  });
  assert.equal(out.problem, '');
  assert.deepEqual([out.api[0].req, 'req' in out.api[1], out.cli[0], 'req' in out.cli[1], out.ui.length], ['R10', false, { name: 'c', req: 'R3', command: 'x', expect: { exit: 0 } }, false, 1]);
});

test('R1: `req` es obligatorio en ui y tiene la forma R<número> en los tres tipos', () => {
  assert.deepEqual(without('req'), refused('no-req:guardar cliente'));
  for (const req of ['', 'R', 'r2', 'R2a', 'xR2', 'R2, R3', ' R2', 'R2\n', 2, null, ['R2']]) assert.deepEqual(flow({ req }), refused('bad-req:guardar cliente'), JSON.stringify(req));
  for (const req of ['R1', 'R12', 'R007']) assert.equal(flow({ req }).ui[0].req, req);
  assert.deepEqual(parse({ api: [{ name: 'a', req: 'HU-1', url: 'http://localhost/a', expect: { status: 200 } }] }), refused('bad-req:a'));
  assert.deepEqual(parse({ cli: [{ name: 'c', req: 'x', command: 'x', expect: { exit: 0 } }] }), refused('bad-req:c'));
});

test('R1: sin nombre, sin url, o con un campo que no existe, se rechaza', () => {
  for (const name of [undefined, '', '  ', 7]) assert.deepEqual(flow({ name }), refused('no-name'));
  for (const bad of [null, 'x', [], 3]) assert.deepEqual(parse({ ui: [bad] }), refused('no-name'));
  for (const url of [undefined, '', '  ', 7]) assert.deepEqual(flow({ url }), refused('no-url:guardar cliente'));
  assert.deepEqual(flow({ step: [] }), refused('unknown-field:guardar cliente.step'), 'una errata no se calla');
  for (const ui of ['x', {}, 5]) assert.deepEqual(parse({ ui }), refused('not-object'));
  assert.deepEqual(parse({ ui: [] }), refused('empty'));
});

test('R1: pasos válidos: goto, click, fill (también vacío), press y wait', () => {
  const steps = [{ goto: '/clientes' }, { click: '#a' }, { fill: '#b', value: '' }, { fill: '#b', value: 'x' }, { press: 'Enter' }, { wait: '#c' }];
  assert.deepEqual(flow({ steps }).ui[0].steps, steps);
  for (const press of PRESS_KEYS) assert.equal(flow({ steps: [{ press }] }).problem, '', press);
});

test('R1: un paso que no está en la lista cerrada, o con campos de más, de menos o de otro tipo, dice cuál es', () => {
  const bad = [{}, null, 'click', ['#a'], { eval: 'alert(1)' }, { click: '' }, { click: '  ' }, { click: 7 }, { click: '#a', value: 'x' }, { click: '#a', wait: '#b' }, { goto: '' }, { goto: 1 },
    { fill: '#a' }, { fill: '', value: 'x' }, { fill: '#a', value: 7 }, { fill: '#a', value: null }, { fill: '#a', value: 'x', extra: 1 }, { value: 'x' }, { press: 'enter' }, { press: 'a' }, { press: 1 }, { wait: '' }, { wait: true }];
  for (const step of bad) assert.deepEqual(flow({ steps: [{ click: '#ok' }, step] }), refused('bad-step:guardar cliente#2'), JSON.stringify(step));
  for (const steps of ['x', {}, 1]) assert.deepEqual(flow({ steps }), refused('bad-steps:guardar cliente'), JSON.stringify(steps));
});

test('R1: comprobaciones válidas: text, visible, hidden, url, value y count', () => {
  const expect = [{ text: '#a', contains: 'x' }, { text: '#a', equals: '' }, { visible: '#a' }, { hidden: '#a' }, { url: '/x' }, { value: '#a', equals: '' }, { count: 'li', equals: 0 }, { count: 'li', equals: 3 }];
  assert.deepEqual(flow({ expect }).ui[0].expect, expect);
});

test('R1: una comprobación fuera de la lista cerrada, o mal formada, dice cuál es; y hace falta al menos una', () => {
  const bad = [{}, null, 'x', { text: '#a' }, { text: '', contains: 'x' }, { text: '#a', contains: '' }, { text: '#a', contains: ' ' }, { text: '#a', contains: 1 }, { text: '#a', equals: 1 }, { text: '#a', contains: 'x', equals: 'x' },
    { visible: '' }, { visible: true }, { hidden: ' ' }, { hidden: 1 }, { url: '' }, { url: 1 }, { value: '#a' }, { value: '', equals: 'x' }, { value: '#a', equals: 1 }, { value: '#a', contains: 'x' },
    { count: 'li' }, { count: '', equals: 1 }, { count: 'li', equals: '3' }, { count: 'li', equals: -1 }, { count: 'li', equals: 1.5 }, { js: '1' }];
  for (const check of bad) assert.deepEqual(flow({ expect: [{ visible: '#ok' }, check] }), refused('bad-expect:guardar cliente#2'), JSON.stringify(check));
  for (const expect of [undefined, [], {}, 'x']) assert.deepEqual(flow({ expect }), refused('no-expect:guardar cliente'), JSON.stringify(expect));
});

test('R1: una sonda mala rechaza el archivo entero, y los nombres son únicos entre los tres tipos', () => {
  const api = { name: 'a', url: 'http://localhost/a', expect: { status: 200 } };
  const cli = { name: 'c', command: 'x', expect: { exit: 0 } };
  assert.deepEqual(parse({ api: [api], ui: [{ ...FLOW, url: '' }] }), refused('no-url:guardar cliente'));
  assert.deepEqual(parse({ api: [api], ui: [{ ...FLOW, name: ' a ' }] }), refused('duplicate:a'));
  assert.deepEqual(parse({ cli: [cli], ui: [{ ...FLOW, name: 'c' }] }), refused('duplicate:c'));
  assert.deepEqual(parse({ ui: [FLOW, FLOW] }), refused('duplicate:guardar cliente'));
});
