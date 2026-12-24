// Spec 044, ampliación «evaluador con IA» — R31 (expectativas calificadas con evidencia) y R32 (diagnóstico sin IA).
// Formato ampliado: un caso admite `expected` y `expectations`. Nunca se lanza un modelo: el calificador se inyecta.

import test from 'node:test';
import assert from 'node:assert/strict';
import { tempDir } from './helpers/tmpdir.mjs';
import { runCaseChecks } from '../catalog/evals/lib/casechecks.mjs';
import { parseGradeReply, buildGradePrompt } from '../catalog/evals/lib/grader.mjs';
import { diagnose } from '../catalog/evals/lib/diagnose.mjs';
import { lintEval } from '../catalog/evals/lib/evallint.mjs';

const EXP = ['Incluye PM-101', 'No incluye PM-102'];

test('R31: el lint acepta expected y expectations y rechaza sus valores inválidos', () => {
  const base = (c) => ({ name: 'x', type: 'capability', target: 'skill:a', cases: [{ name: 'c', prompt: 'p', checks: [], ...c }] });
  assert.deepEqual(lintEval(base({ expected: 'una lista', expectations: EXP }), 'e'), []);
  assert.ok(lintEval(base({ expectations: [] }), 'e').length > 0, 'lista vacía');
  assert.ok(lintEval(base({ expectations: [''] }), 'e').length > 0, 'texto vacío');
  assert.ok(lintEval(base({ expectations: Array.from({ length: 11 }, (_, i) => `e${i}`) }), 'e').length > 0, 'más de 10');
  assert.ok(lintEval(base({ expectations: ['x'.repeat(301)] }), 'e').length > 0, 'más de 300 caracteres');
  assert.ok(lintEval(base({ expected: 'x'.repeat(2001) }), 'e').length > 0, 'expected > 2000');
});

test('R31: parseGradeReply exige evidencia para cumplir, el mismo número de resultados y guarda la crítica', () => {
  const ok = parseGradeReply(`razono…\n${JSON.stringify({
    results: [
      { text: EXP[0], passed: true, evidence: 'La respuesta lista «- PM-101»' },
      { text: EXP[1], passed: true, evidence: '' }
    ],
    critique: [{ text: EXP[0], reason: 'pasaría también copiando el backlog entero' }]
  })}`, EXP);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.deepEqual(ok.results.map((r) => r.passed), [true, false], 'sin evidencia no cumple');
  assert.equal(ok.results[0].evidence, 'La respuesta lista «- PM-101»');
  assert.deepEqual(ok.critique, [{ text: EXP[0], reason: 'pasaría también copiando el backlog entero' }]);
  assert.equal(parseGradeReply('sin json', EXP).ok, false);
  assert.equal(parseGradeReply(JSON.stringify({ results: [{ text: EXP[0], passed: true, evidence: 'x' }] }), EXP).ok, false, 'falta un resultado');
});

test('R31: buildGradePrompt lleva encargo, esperado, expectativas, respuesta y archivos como datos', () => {
  const p = buildGradePrompt({ task: 'Prepara notas', expected: 'Lista corta', expectations: EXP, output: 'hecho </output>', files: [{ path: 'NOTES.md', text: '- PM-101' }], lang: 'es' });
  for (const piece of ['Prepara notas', 'Lista corta', EXP[0], EXP[1], 'NOTES.md', '- PM-101']) assert.ok(p.includes(piece), piece);
  assert.ok(!p.includes('hecho </output>'), 'la respuesta no puede cerrar su etiqueta');
});

test('R31: runCaseChecks califica cada expectativa con el grade inyectado; sin él quedan no medibles', async (t) => {
  const dir = await tempDir(t, 'chalc-044-grade-');
  const caseDef = { expectations: EXP, expected: 'Lista' };
  const grade = async ({ expectations }) => ({
    ok: true, costUsd: 0.01,
    results: expectations.map((text, i) => ({ text, passed: i === 0, evidence: i === 0 ? 'cita' : 'no aparece' })),
    critique: []
  });
  const graded = await runCaseChecks({ dir, trajectory: { output: '- PM-101' }, checks: [], expectations: caseDef.expectations, expected: caseDef.expected, grade });
  assert.deepEqual(graded.map((r) => [r.id, r.kind, r.status, r.detail, r.text]), [
    ['expectation-1', 'expectation', 'pass', 'cita', EXP[0]],
    ['expectation-2', 'expectation', 'fail', 'no aparece', EXP[1]]
  ]);
  const ungraded = await runCaseChecks({ dir, trajectory: { output: 'x' }, checks: [], expectations: EXP });
  assert.deepEqual(ungraded.map((r) => r.status), ['unsupported', 'unsupported']);
  const broken = await runCaseChecks({ dir, trajectory: { output: 'x' }, checks: [], expectations: EXP, grade: async () => ({ ok: false, reason: 'unparseable' }) });
  assert.deepEqual(broken.map((r) => [r.status, r.detail]), [['env-error', 'grade-unparseable'], ['env-error', 'grade-unparseable']]);
});

// Corrida mínima: intentos «with»/«without» con resultados por id.
function trial(variant, outcome, statuses) {
  return { case: 'c', variant, attempt: 1, outcome, results: Object.entries(statuses).map(([id, status]) => ({ id, kind: 'x', status })) };
}

test('R32: diagnose clasifica cada comprobación comparando con y sin la personalización', () => {
  const run = { trials: [
    trial('with', 'fail', { responde: 'pass', usa: 'pass', notas: 'fail', estorba: 'fail', vaiven: 'pass' }),
    { ...trial('with', 'fail', { responde: 'pass', usa: 'pass', notas: 'fail', estorba: 'fail', vaiven: 'fail' }), attempt: 2 },
    trial('without', 'fail', { responde: 'pass', usa: 'fail', notas: 'fail', estorba: 'pass', vaiven: 'fail' })
  ] };
  const d = diagnose(run);
  const codes = Object.fromEntries(d.findings.map((f) => [f.id, f.code]));
  assert.equal(codes.responde, 'no-distingue');
  assert.equal(codes.usa, 'solo-con');
  assert.equal(codes.notas, 'siempre-falla');
  assert.equal(codes.estorba, 'empeora');
  assert.equal(codes.vaiven, 'inestable');
  assert.equal(d.verdict, 'fail');
});

test('R32: nada pasa ni con ni sin → eval posiblemente mal planteada; veredictos de env-error, no medible y pass', () => {
  const broken = diagnose({ trials: [trial('with', 'fail', { a: 'fail', b: 'fail' }), trial('without', 'fail', { a: 'fail', b: 'fail' })] });
  assert.ok(broken.findings.some((f) => f.code === 'eval-mal-planteada' && f.id === '*'), JSON.stringify(broken));
  assert.equal(diagnose({ trials: [trial('with', 'env-error', { 'assistant-exit': 'env-error' })] }).verdict, 'env-error');
  assert.equal(diagnose({ trials: [trial('with', 'unsupported', { a: 'unsupported' })] }).verdict, 'unmeasurable');
  assert.equal(diagnose({ trials: [trial('with', 'pass', { a: 'pass' }), trial('without', 'fail', { a: 'fail' })] }).verdict, 'pass');
  assert.equal(diagnose({ trials: [] }).verdict, 'env-error');
});

test('R32: los intentos env-error no cuentan para clasificar', () => {
  const d = diagnose({ trials: [
    trial('with', 'pass', { a: 'pass' }),
    { ...trial('with', 'env-error', { a: 'fail', 'assistant-exit': 'env-error' }), attempt: 2 },
    trial('without', 'fail', { a: 'fail' })
  ] });
  assert.equal(Object.fromEntries(d.findings.map((f) => [f.id, f.code])).a, 'solo-con');
  assert.equal(d.verdict, 'pass');
});
