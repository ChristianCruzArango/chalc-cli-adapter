// Spec 044, Bloque 3, T10 — tasa de acierto, pass@k, pass^k, inestables y no-discriminan (R18).
//
// Contrato (plan.md, «Contrato del bloque 3») sobre `catalog/evals/lib/stats.mjs`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { passAtK, passPowK, caseStats, nonDiscriminating } from '../catalog/evals/lib/stats.mjs';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} ≠ ${b}`);

test('R18: pass@k con el estimador insesgado 1 − C(n−c,k)/C(n,k)', () => {
  close(passAtK(5, 2, 1), 0.4);
  close(passAtK(5, 2, 2), 1 - 3 / 10);
  close(passAtK(5, 2, 4), 1);
  close(passAtK(10, 3, 3), 1 - 35 / 120);
  close(passAtK(4, 0, 2), 0);
  close(passAtK(4, 4, 2), 1);
  assert.equal(passAtK(3, 1, 4), null, 'k mayor que n');
  assert.equal(passAtK(0, 0, 1), null, 'sin intentos');
  // C(100,100)/C(200,100) en logaritmos: n grande sin desbordar ni perder precisión
  let log = 0;
  for (let i = 0; i < 100; i++) log += Math.log(100 - i) - Math.log(200 - i);
  close(passAtK(200, 100, 100), 1 - Math.exp(log));
});

test('R18: pass^k = (c/n)^k y null sin intentos', () => {
  close(passPowK(4, 3, 2), 0.5625);
  close(passPowK(5, 5, 3), 1);
  close(passPowK(5, 0, 1), 0);
  assert.equal(passPowK(0, 0, 2), null);
});

test('R18: caseStats cuenta solo pass/fail; entorno y no soportado no cuentan; desconocido ≠ 0', () => {
  const s = caseStats(['pass', 'fail', 'env-error', 'pass', 'unsupported'], 2);
  assert.equal(s.trials, 3);
  assert.equal(s.passed, 2);
  assert.equal(s.envErrors, 1);
  close(s.passRate, 2 / 3);
  close(s.passAtK, 1);
  close(s.passPowK, 4 / 9);
  assert.equal(s.flaky, true);

  const stable = caseStats(['pass', 'pass'], 1);
  assert.equal(stable.flaky, false);
  close(stable.passRate, 1);
  assert.equal(caseStats(['fail', 'fail'], 1).flaky, false);

  const unknown = caseStats(['env-error', 'unsupported'], 1);
  assert.deepEqual(unknown, { trials: 0, passed: 0, envErrors: 1, passRate: null, passAtK: null, passPowK: null, flaky: false });
});

test('R18: no-discriminan = comprobaciones que pasan en todos los intentos con y sin la personalización', () => {
  const trial = (pairs) => pairs.map(([id, status]) => ({ id, kind: 'x', status, detail: '' }));
  const withTrials = [
    trial([['a', 'pass'], ['b', 'pass'], ['c', 'pass'], ['d', 'unsupported']]),
    trial([['a', 'pass'], ['b', 'pass'], ['c', 'fail'], ['d', 'unsupported']])
  ];
  const withoutTrials = [
    trial([['a', 'pass'], ['b', 'fail'], ['c', 'pass'], ['d', 'unsupported']]),
    trial([['a', 'pass'], ['b', 'pass'], ['c', 'pass'], ['d', 'unsupported']])
  ];
  assert.deepEqual(nonDiscriminating(withTrials, withoutTrials), ['a']);
  assert.deepEqual(nonDiscriminating(withTrials, []), [], 'sin línea base no se puede decir');
  assert.deepEqual(nonDiscriminating([], withoutTrials), []);
});
