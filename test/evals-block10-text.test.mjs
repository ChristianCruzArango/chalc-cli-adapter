// R27, R29–R35. Todas las etiquetas y mensajes de aprobación deben ser visibles en ambos idiomas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LABELS } from '../catalog/live/lib/labels.mjs';
import { MESSAGES, textOf } from '../catalog/evals/lib/i18n.mjs';

test('R27: sin textos vacíos, paridad de claves, parámetros y planes bilingües', () => {
  // Los textos de R44–R47 que reciben un objeto o una lista (brief 42).
  const side = { cases: 2, trials: 3 };
  const shaped = {
    planSplits: { train: side, test: side }, candidateMissing: ['a', 'b'],
    importDone: { total: 3, positive: 1, negative: 1, unlabeled: 1 }
  };
  const pending = [[LABELS.es, LABELS.en], [MESSAGES.es, MESSAGES.en]];
  for (const [es, en] of pending) {
    assert.ok(Object.keys(es).length);
    assert.deepEqual(Object.keys(es).sort(), Object.keys(en).sort());
    for (const key of Object.keys(es)) {
      assert.equal(typeof es[key], typeof en[key], key);
      if (typeof es[key] === 'object') { pending.push([es[key], en[key]]); continue; }
      for (const value of [es[key], en[key]]) {
        if (typeof value === 'string') assert.ok(value.trim(), key);
        else {
          const plan = { runs: 144, queryCount: 16, runsPerQuery: 3, rewrites: 2 };
          const sample = key === 'ambiguousItem' ? ['a','b'] : key === 'optimizePlan' ? plan : 2;
          for (const first of [0, 1, 2]) {
            const text = value(Object.hasOwn(shaped, key) ? shaped[key] : first, sample, 3, 4, true);
            assert.ok(text?.trim(), key);
            assert.ok(!text.includes('undefined'), key);
          }
        }
      }
    }
  }
  for (const lang of ['es','en']) {
    const t = textOf(lang);
    assert.equal(t, MESSAGES[lang]);
    assert.equal(t.evalsCount(1), '1 eval');
    assert.equal(t.evalsCount(2), '2 evals');
    assert.ok(t.planHeader('X','Y').includes('Y'));
    assert.ok(!t.planHeader('X').includes('undefined'));
    assert.ok(t.lintError('A','B','C').includes('B'));
    assert.ok(t.optimizePlan('X', { runs: 144, queryCount: 16, runsPerQuery: 3, rewrites: 2 }).includes('16'));
    assert.ok(t.usage.includes('--iterations'));
    assert.ok(LABELS[lang].evals.authorAi.length > 5);
  }
});

test('R27, R34: el plan de una reescritura se expresa en singular', () => {
  const plan = { runs: 96, queryCount: 16, runsPerQuery: 3, rewrites: 1 };
  for (const [lang, end] of [['es','1 reescritura.'], ['en','1 rewrite.']]) {
    const render = MESSAGES[lang].optimizePlan;
    assert.ok(render('X', plan).endsWith(end));
    assert.ok(render('X', { ...plan, rewrites: 2 }).endsWith(end.replace('1', '2').replace('.', 's.')));
  }
});
