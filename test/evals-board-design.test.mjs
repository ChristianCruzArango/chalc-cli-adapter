// Spec 044, R41 (T47). Funciones puras de la vista de evals: agrupar, estado y acción de cada tarjeta,
// color por umbrales, aporte medido en expectativas, tiempo relativo, filas del detalle y diagnóstico agrupado.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cardState, criteriaOf, gainOf, groupByKind, relativeTime, runState, toneOf
} from '../catalog/live/lib/evalview.mjs';
import { checkLabel, diagnosisGroups, resultRows } from '../catalog/live/lib/evalrows.mjs';
import { LABELS } from '../catalog/live/lib/labels.mjs';

const expectation = (id, status, detail = '') => ({ id, kind: 'expectation', text: 'Texto ' + id, status, detail });
const trial = (variant, results, extra = {}) => ({
  case: 'caso', attempt: 1, variant, outcome: results.every(r => r.status === 'pass') ? 'pass' : 'fail', results, ...extra
});
const criteria = (withPassed, withTotal, withoutPassed, withoutTotal) => ({
  source: 'expectations', with: { passed: withPassed, total: withTotal }, without: { passed: withoutPassed, total: withoutTotal }
});

test('R41: las tarjetas se agrupan por tipo en orden fijo y solo aparecen los tipos presentes', () => {
  const items = [
    { kind: 'instructions', id: 'CLAUDE.md' }, { kind: 'skill', id: 'b' }, { kind: 'agent', id: 'x' }, { kind: 'skill', id: 'a' }
  ];
  const groups = groupByKind(items);
  assert.deepEqual(groups.map(g => g.kind), ['skill', 'agent', 'instructions']);
  assert.deepEqual(groups[0].items.map(i => i.id), ['b', 'a'], 'conserva el orden recibido');
  assert.deepEqual(groupByKind([]), []);
  assert.deepEqual(groupByKind([{ kind: 'hook', id: 'h' }, { kind: 'mcp', id: 'm' }, { kind: 'command', id: 'c' }]).map(g => g.kind),
    ['mcp', 'command', 'hook']);
});

test('R41: el aporte sale de las expectativas; sin ellas, de las comprobaciones; sin datos es nulo', () => {
  const trials = [
    trial('with', [expectation('e1', 'pass'), expectation('e2', 'pass'), expectation('e3', 'fail'),
      { id: 'uses-target', kind: 'skill-used', status: 'fail' }]),
    trial('without', [expectation('e1', 'pass'), expectation('e2', 'fail'), expectation('e3', 'fail'),
      { id: 'uses-target', kind: 'skill-used', status: 'fail' }])
  ];
  assert.deepEqual(criteriaOf(trials), criteria(2, 3, 1, 3));
  assert.deepEqual(gainOf(criteriaOf(trials)), { with: 2 / 3, without: 1 / 3, delta: 33 });
  const checks = [trial('with', [{ id: 'a', kind: 'file-exists', status: 'pass' }, { id: 'b', kind: 'diff-empty', status: 'fail' }])];
  assert.deepEqual(criteriaOf(checks), { source: 'checks', with: { passed: 1, total: 2 }, without: { passed: 0, total: 0 } });
  assert.deepEqual(gainOf(criteriaOf(checks)), { with: 0.5, without: null, delta: null });
  // Los intentos sin medir (error de entorno, no medible) y las corridas antiguas sin resultados no cuentan como 0 %.
  assert.equal(criteriaOf([{ variant: 'with', outcome: 'env-error', results: [expectation('e1', 'fail')] }]), null);
  assert.equal(criteriaOf([{ variant: 'with', outcome: 'fail' }]), null);
  assert.equal(criteriaOf(undefined), null);
  assert.equal(gainOf(null), null);
  assert.equal(gainOf(criteria(0, 0, 2, 3)), null, 'sin lado «con» no hay aporte');
});

test('R41: verde si aporta ≥ 10 pts y con ≥ 80 %; rojo si empeora o con < 50 %; ámbar el resto; gris sin datos', () => {
  const tone = (w, wo) => toneOf(gainOf(criteria(w, 100, wo, 100)));
  assert.equal(tone(88, 52), 'ok');
  assert.equal(tone(80, 70), 'ok', 'umbrales incluidos: +10 y 80 %');
  assert.equal(tone(80, 71), 'warn', 'aporta 9: poco');
  assert.equal(tone(79, 40), 'warn', 'con < 80 %');
  assert.equal(tone(90, 90), 'warn', 'no aporta');
  assert.equal(tone(60, 70), 'fail', 'empeora');
  assert.equal(tone(49, 10), 'fail', 'con < 50 %');
  assert.equal(tone(50, 10), 'warn');
  // Sin línea base solo se conoce el lado «con».
  assert.equal(toneOf({ with: 0.8, without: null, delta: null }), 'ok');
  assert.equal(toneOf({ with: 0.6, without: null, delta: null }), 'warn');
  assert.equal(toneOf({ with: 0.2, without: null, delta: null }), 'fail');
  assert.equal(toneOf(null), 'mute');
});

test('R41: cada tarjeta tiene un estado y UNA acción principal según su situación', () => {
  const done = (c, extra = {}) => ({ id: '20261223-073449-abcdef', status: 'done', passRate: 0, criteria: c, ...extra });
  const base = { kind: 'skill', id: 's', evalFiles: ['evals/s/a.eval.yaml'], candidates: [] };
  const state = (item, starting) => { const { state: s, tone, action } = cardState(item, starting); return [s, tone, action]; };
  assert.deepEqual(state({ ...base, evalFiles: [] }), ['none', 'mute', 'author']);
  assert.deepEqual(state({ ...base, evalFiles: [], proposals: [{ n: 1, cases: ['a'] }] }), ['none', 'mute', 'review']);
  assert.deepEqual(state({ ...base, lastRun: null }), ['untested', 'mute', 'run']);
  assert.deepEqual(state(base, true), ['starting', 'ink', null]);
  assert.deepEqual(state({ ...base, lastRun: { status: 'running', progress: { done: 0, total: 2 } } }), ['running', 'ink', null]);
  assert.deepEqual(state({ ...base, evalFiles: [], ai: { status: 'running' } }), ['working', 'ink', null]);
  assert.deepEqual(state({ ...base, lastRun: { status: 'cancelled' } }), ['cancelled', 'mute', 'run']);
  assert.deepEqual(state({ ...base, lastRun: { status: 'failed', passRate: null } }), ['error', 'warn', 'run']);
  assert.deepEqual(state({ ...base, lastRun: { status: 'done', passRate: null } }), ['unmeasured', 'mute', 'run']);
  // Una corrida anterior sin recuento conserva su veredicto: la tarjeta no contradice a la tabla.
  assert.deepEqual(state({ ...base, lastRun: { id: 'r1', status: 'done', passRate: 0 } }), ['fail', 'fail', 'improve']);
  assert.deepEqual(state({ ...base, lastRun: { status: 'done', passRate: 0 } }), ['fail', 'fail', 'run']);
  assert.deepEqual(state({ ...base, lastRun: { id: 'r1', status: 'done', passRate: 1 } }), ['pass', 'ok', 'run']);
  // Con fallos → mejorar con IA; todo cumplido → probar de nuevo; con candidato editado → ver la mejora.
  assert.deepEqual(state({ ...base, lastRun: done(criteria(88, 100, 52, 100)) }), ['measured', 'ok', 'improve']);
  assert.deepEqual(state({ ...base, lastRun: done(criteria(3, 3, 1, 3), { passRate: 1 }) }), ['measured', 'ok', 'run']);
  assert.deepEqual(state({ ...base, lastRun: done(criteria(1, 3, 1, 3)), candidates: [1], candidateChanges: { 1: 2 } }),
    ['measured', 'fail', 'view']);
  assert.deepEqual(state({ ...base, lastRun: done(criteria(1, 3, 1, 3)), candidates: [1], candidateChanges: { 1: 0 } }),
    ['measured', 'fail', 'improve'], 'una copia sin cambios no es una mejora que ver');
  // El veredicto del diagnóstico manda sobre la tasa de intentos; sin id no se puede pedir la mejora.
  assert.equal(cardState({ ...base, lastRun: done(criteria(3, 3, 1, 3), { diagnosis: { verdict: 'pass' } }) }).action, 'run');
  assert.equal(cardState({ ...base, lastRun: { ...done(criteria(1, 3, 1, 3)), id: undefined } }).action, 'run');
  assert.deepEqual(cardState({ ...base, lastRun: done(criteria(88, 100, 52, 100)) }).gain, { with: 0.88, without: 0.52, delta: 36 });
});

test('R41: la fecha de una corrida se lee como tiempo relativo', () => {
  const w = LABELS.es.words;
  const now = Date.parse('2026-12-23T12:00:00Z');
  const ago = (ms) => relativeTime(new Date(now - ms).toISOString(), now, { ...w, d: 'd' });
  assert.equal(ago(5_000), w.justNow);
  assert.equal(ago(59_000), w.justNow);
  assert.equal(ago(5 * 60_000), 'hace 5 min');
  assert.equal(ago(2 * 3600_000 + 59 * 60_000), 'hace 2 h');
  assert.equal(ago(3 * 86400_000), 'hace 3 d');
  assert.equal(relativeTime('no-es-fecha', now, w), '—');
  assert.equal(relativeTime(new Date(now + 60_000).toISOString(), now, w), w.justNow, 'un reloj adelantado no da tiempos negativos');
});

test('R41: el estado de una corrida para su pastilla', () => {
  assert.equal(runState({ status: 'running' }), 'running');
  assert.equal(runState({ status: 'cancelled' }), 'cancelled');
  assert.equal(runState({ status: 'failed', passRate: null }), 'env-error');
  assert.equal(runState({ status: 'done', passRate: null, envError: 'x' }), 'env-error');
  // Un error de entorno sin motivo llega como cadena vacía y sigue siendo un error de entorno.
  assert.equal(runState({ status: 'done', passRate: null, envError: '' }), 'env-error');
  assert.equal(runState({ status: 'done', passRate: 1 }), 'pass');
  assert.equal(runState({ status: 'done', passRate: 0.5 }), 'fail');
  assert.equal(runState({ status: 'done', passRate: 0, diagnosis: { verdict: 'pass' } }), 'pass');
  assert.equal(runState({ status: 'done', passRate: 1, diagnosis: { verdict: 'unmeasurable' } }), 'unmeasured');
  assert.equal(runState({ status: 'done', passRate: null }), 'unmeasured');
});

test('R41: el detalle da una fila por expectativa con su resultado con y sin, etiqueta y evidencia', () => {
  const trials = [
    trial('with', [expectation('gana', 'pass', 'cita con'), expectation('igual', 'pass'), expectation('nunca', 'fail'),
      expectation('peor', 'fail'), expectation('varia', 'pass'), { id: 'uses-target', kind: 'skill-used', skill: 'validar-informe', status: 'fail' }]),
    trial('with', [expectation('varia', 'fail')], { attempt: 2 }),
    trial('without', [expectation('gana', 'fail', 'cita sin'), expectation('igual', 'pass'), expectation('nunca', 'fail'),
      expectation('peor', 'pass'), expectation('varia', 'fail'), { id: 'uses-target', kind: 'skill-used', skill: 'validar-informe', status: 'fail' }]),
    { case: 'caso', variant: 'with', attempt: 3, outcome: 'env-error', results: [expectation('gana', 'fail')] }
  ];
  const rows = resultRows(trials);
  assert.deepEqual(rows.map(r => [r.id, r.with, r.without, r.tag]), [
    ['gana', 'pass', 'fail', 'gain'], ['igual', 'pass', 'pass', 'same'], ['nunca', 'fail', 'fail', 'never'],
    ['peor', 'fail', 'pass', 'worse'], ['varia', 'mixed', 'fail', 'flaky'], ['uses-target', 'fail', 'fail', 'never']
  ]);
  assert.equal(rows[0].text, 'Texto gana');
  assert.deepEqual(rows[0].evidence, { with: 'cita con', without: 'cita sin' });
  assert.equal(rows[5].text, undefined, 'una comprobación no trae texto: se nombra con checkLabel');
  assert.equal(rows[5].check.skill, 'validar-informe');
  // Sin línea base no hay etiqueta de contraste, salvo lo que solo depende del lado «con».
  const alone = resultRows([trial('with', [expectation('a', 'pass'), expectation('b', 'fail')])]);
  assert.deepEqual(alone.map(r => [r.with, r.without, r.tag]), [['pass', null, null], ['fail', null, 'unmet']]);
  // «Siempre falla» afirma algo de los dos lados: sin medir la base solo se puede decir que no se cumple.
  assert.deepEqual(diagnosisGroups(alone), [{ tag: 'unmet', count: 1, total: 2 }]);
  // Dos casos con el mismo id no se mezclan.
  const two = resultRows([trial('with', [expectation('x', 'pass')]), { ...trial('with', [expectation('x', 'fail')]), case: 'otro' }]);
  assert.deepEqual(two.map(r => [r.case, r.with]), [['caso', 'pass'], ['otro', 'fail']]);
  assert.deepEqual(resultRows(undefined), []);
});

test('R41: el diagnóstico se agrupa por causa, con recuento y en orden de gravedad', () => {
  const rows = [{ tag: 'same', kind: 'expectation' }, { tag: 'gain', kind: 'expectation' }, { tag: 'same', kind: 'expectation' },
    { tag: 'worse', kind: 'expectation' }, { tag: null, kind: 'expectation' }, { tag: 'never', kind: 'skill-used' }];
  assert.deepEqual(diagnosisGroups(rows), [
    { tag: 'worse', count: 1, total: 6 }, { tag: 'never', count: 1, total: 6 }, { tag: 'same', count: 2, total: 6 }, { tag: 'gain', count: 1, total: 6 }
  ]);
  assert.deepEqual(diagnosisGroups([]), []);
});

test('R41: una comprobación se nombra en lenguaje llano, nunca con su id', () => {
  for (const lang of ['es', 'en']) {
    const names = LABELS[lang].evalRowText;
    const text = checkLabel({ id: 'uses-target', kind: 'skill-used', skill: 'validar-informe', status: 'fail' }, names);
    assert.match(text, /validar-informe/);
    assert.doesNotMatch(text, /uses-target|skill-used/);
    assert.match(checkLabel({ kind: 'agent-used', agent: 'revisor', used: false }, names), /revisor/);
    // Las corridas antiguas guardaban el nombre solo en detail.
    assert.match(checkLabel({ id: 'x', kind: 'skill-used', detail: 'notas' }, names), /notas/);
    assert.equal(checkLabel({ id: 'raro', kind: 'tipo-nuevo' }, names), names.other);
    assert.equal(checkLabel({ id: 'r', kind: 'output-matches', pattern: '\\S' }, names), names.response);
  }
  assert.equal(checkLabel({ kind: 'skill-used', skill: 'validar-informe' }, LABELS.es.evalRowText), 'Usa la skill validar-informe');
});

test('R41, R27: las etiquetas nuevas existen en es y en con paridad exacta', () => {
  const keys = (o) => Object.entries(o).flatMap(([k, v]) => v && typeof v === 'object' ? keys(v).map(s => k + '.' + s) : [k]).sort();
  for (const group of ['evals', 'evalRowText', 'evalTags', 'evalGroups', 'evalStates', 'evalHelp', 'evalForm']) {
    assert.ok(LABELS.es[group], group);
    assert.deepEqual(keys(LABELS.es[group]), keys(LABELS.en[group]), group);
  }
  assert.deepEqual(keys(LABELS.es), keys(LABELS.en));
});
