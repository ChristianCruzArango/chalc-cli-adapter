// Spec 044 (evals de las personalizaciones), Bloque 2, T6 — validación estática (R7).
//
// Contrato (plan.md, «Contrato del bloque 2») sobre `catalog/evals/lib/evallint.mjs`:
// - `lintEval(value, file)` → lista de `{ file, field, code }` (vacía si la eval es válida); nunca llama a un modelo
//   ni toca el disco. `field` es la ruta del campo (`cases[0].checks[1].pattern`).

import test from 'node:test';
import assert from 'node:assert/strict';
import { lintEval } from '../catalog/evals/lib/evallint.mjs';

const FILE = 'evals/release-notes/typical.eval.yaml';

function valid() {
  return {
    name: 'notas',
    type: 'regression',
    target: 'skill:release-notes',
    trials: 2,
    timeout: 60,
    baseline: false,
    setup: { files: { 'data/backlog.json': '{}' }, commands: ['git init -q'] },
    cases: [{
      name: 'tipica',
      prompt: 'Prepara las notas.',
      rubric: ['Solo lo terminado'],
      checks: [
        { id: 'c1', kind: 'output-contains', text: 'PM-101' },
        { id: 'c2', kind: 'output-matches', pattern: '^- ', flags: 'm' },
        { id: 'c3', kind: 'file-exists', path: 'NOTES.md' },
        { id: 'c4', kind: 'file-contains', path: 'NOTES.md', text: 'PM' },
        { id: 'c5', kind: 'file-matches', path: 'NOTES.md', pattern: 'PM-\\d+' },
        { id: 'c6', kind: 'file-unchanged', path: 'data/backlog.json' },
        { id: 'c7', kind: 'diff-empty' },
        { id: 'c8', kind: 'command', run: 'npm test', exit: 0, output: 'ok' },
        { id: 'c9', kind: 'skill-used', skill: 'release-notes', used: true },
        { id: 'c10', kind: 'tool-called', tool: 'mcp__github__list', called: false },
        { id: 'c11', kind: 'max-turns', max: 10 },
        { id: 'c12', kind: 'max-time', seconds: 90 },
        { id: 'c13', kind: 'judge', scoring: 'binary' }
      ]
    }]
  };
}

const codes = (errors) => errors.map((e) => `${e.field}:${e.code}`).sort();

test('R7: una eval con todos los campos y todos los tipos de comprobación es válida', () => {
  assert.deepEqual(lintEval(valid(), FILE), []);
  const minimal = { name: 'm', type: 'capability', target: 'mi-skill', cases: [{ name: 'a', prompt: 'p', checks: [{ id: 'x', kind: 'diff-empty' }] }] };
  assert.deepEqual(lintEval(minimal, FILE), []);
});

test('R7: campos desconocidos en cualquier nivel se rechazan con archivo y campo', () => {
  const ev = valid();
  ev.extra = 1;
  ev.setup.otro = 1;
  ev.cases[0].nota = 'x';
  ev.cases[0].checks[0].pattern = 'y';
  ev.cases[0].checks[6].path = 'z';
  const errors = lintEval(ev, FILE);
  assert.ok(errors.every((e) => e.file === FILE));
  assert.deepEqual(codes(errors), [
    'cases[0].checks[0].pattern:unknown-field',
    'cases[0].checks[6].path:unknown-field',
    'cases[0].nota:unknown-field',
    'extra:unknown-field',
    'setup.otro:unknown-field'
  ]);
});

test('R7: tipo de comprobación desconocido y nombres de comprobación repetidos', () => {
  const ev = valid();
  ev.cases[0].checks[1].kind = 'output-magic';
  ev.cases[0].checks[2].id = 'c1';
  assert.deepEqual(codes(lintEval(ev, FILE)), [
    'cases[0].checks[1].kind:unknown-check-kind',
    'cases[0].checks[2].id:duplicate-check-id'
  ]);
  const two = valid();
  two.cases.push({ name: 'otro', prompt: 'p', checks: [{ id: 'c1', kind: 'diff-empty' }] });
  assert.deepEqual(lintEval(two, FILE), [], 'el mismo id en casos distintos es válido');
});

test('R7: expresiones regulares inválidas (patrón, flags y salida de comando)', () => {
  const ev = valid();
  ev.cases[0].checks[1].pattern = '(sin cerrar';
  ev.cases[0].checks[4].flags = 'zz';
  ev.cases[0].checks[7].output = '[a-';
  assert.deepEqual(codes(lintEval(ev, FILE)), [
    'cases[0].checks[1].pattern:invalid-regex',
    'cases[0].checks[4].flags:invalid-regex',
    'cases[0].checks[7].output:invalid-regex'
  ]);
});

test('R7: rutas que salen del proyecto (absolutas, .., unidad Windows, UNC) en setup y en comprobaciones', () => {
  for (const bad of ['/etc/passwd', '../fuera.txt', 'a/../../b', 'C:\\Windows\\x', 'c:/x', '\\\\srv\\share\\x', 'a\\..\\..\\b', '']) {
    const ev = valid();
    ev.setup.files = { [bad]: 'x' };
    ev.cases[0].checks[2].path = bad;
    const got = codes(lintEval(ev, FILE));
    assert.deepEqual(got, [`cases[0].checks[2].path:path-outside`, `setup.files.${bad}:path-outside`], `ruta ${JSON.stringify(bad)}`);
  }
  const ok = valid();
  ok.cases[0].checks[2].path = 'docs/./a..b.md';
  assert.deepEqual(lintEval(ok, FILE), []);
});

test('R7: faltantes y valores inválidos se rechazan con su campo', () => {
  const ev = valid();
  delete ev.name;
  ev.type = 'smoke';
  ev.target = 'robot:x';
  ev.trials = 0;
  ev.timeout = 1.5;
  ev.baseline = 'si';
  ev.cases[0].checks[8].used = 'yes';
  ev.cases[0].checks[10].max = 0;
  ev.cases[0].checks[12].scoring = 'stars';
  delete ev.cases[0].checks[3].text;
  assert.deepEqual(codes(lintEval(ev, FILE)), [
    'baseline:invalid-value',
    'cases[0].checks[10].max:invalid-value',
    'cases[0].checks[12].scoring:invalid-value',
    'cases[0].checks[3].text:missing-field',
    'cases[0].checks[8].used:invalid-value',
    'name:missing-field',
    'target:invalid-value',
    'timeout:invalid-value',
    'trials:invalid-value',
    'type:invalid-value'
  ]);
  assert.deepEqual(codes(lintEval({ name: 'n', type: 'regression', target: 'x', cases: [] }, FILE)), ['cases:invalid-value']);
  assert.deepEqual(codes(lintEval([], FILE)), [':invalid-value']);
});
