// El plan contra el código real: qué cuenta como encabezado, como viñeta y como «vacío» en las dos listas
// de `plan.md` (R1, R2). Lo escribe un modelo: el lector tolera sangrías y espacios, y nada más.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { planCode, planCodeProblems } from '../catalog/gate/lib/plancode.mjs';
import { RULES } from '../catalog/gate/lib/rules.mjs';

const paths = (section) => section.entries.map((entry) => entry.path);
const plan = (...lines) => lines.join('\n');

test('R1: el encabezado de cada lista se reconoce con sangría, varios espacios y dos puntos', () => {
  for (const heading of ['### Código nuevo', '  ###   Código nuevo', '## código nuevo :', '### New code:   ', '###### NEW CODE']) {
    const { created } = planCode(plan(heading, '- `a.js`'));
    assert.deepEqual(paths(created), ['a.js'], JSON.stringify(heading));
  }
  for (const heading of ['### Código que se toca', '  ##   Code to change :  ']) {
    assert.deepEqual(paths(planCode(plan(heading, '- `a.js`')).touched), ['a.js'], JSON.stringify(heading));
  }
});

test('R1: un texto que solo se parece al encabezado no abre la lista', () => {
  const impostors = [
    '### Código nuevo y viejo', '### Código nuevos', '### Código nuevo:x', 'ver ### Código nuevo', 'x### Código nuevo',
    '### Código que se toca después', '### Código que se tocan', '### Code to change:now', 'see ## Code to change', 'x## Code to change'
  ];
  for (const heading of impostors) {
    const found = planCode(plan(heading, '- `a.js`'));
    assert.deepEqual([found.touched.line, found.created.line], [0, 0], JSON.stringify(heading));
  }
});

test('R1: otro encabezado cierra la lista; una almohadilla en medio de una línea no', () => {
  const closed = planCode(plan('### Código nuevo', '- `a.js`', '  ## Trazabilidad', '- `b.js`'));
  assert.deepEqual(paths(closed.created), ['a.js']);
  const open = planCode(plan('### Código nuevo', '- `a.js`', 'nota: el issue # 12', 'x# no es encabezado', '- `b.js`'));
  assert.deepEqual(paths(open.created), ['a.js', 'b.js']);
});

test('R1: solo cuenta la viñeta que empieza la línea, con uno o más espacios tras el guion', () => {
  const { created } = planCode(plan('### Código nuevo', '- `a.js`', '  *   `b.js` con nota', 'nota - `c.js`', 'x- `d.js`'));
  assert.deepEqual(paths(created), ['a.js', 'b.js']);
  assert.deepEqual(created.unfilled, []);
});

test('R1: la ruta va entre acentos graves al principio de la viñeta, sin espacios ni `./` de más', () => {
  const { created } = planCode(plan('### Código nuevo', '- ` src/a.js `', '- `./src/b.js`', '- ver `src/c.js`', '- src/d.js'));
  assert.deepEqual(paths(created), ['src/a.js', 'src/b.js']);
  assert.deepEqual(created.unfilled, [4, 5], 'una viñeta sin ruta al principio cuenta como sin rellenar');
});

test('R1: «ninguno» declara la lista vacía solo si es todo lo que dice la viñeta', () => {
  for (const bullet of ['- ninguno', '- Ninguna.', '-   none  ', '* NONE.']) {
    const { created } = planCode(plan('### Código nuevo', bullet));
    assert.deepEqual([created.none, created.unfilled], [true, []], JSON.stringify(bullet));
  }
  for (const bullet of ['- ninguno todavía', '- casi ninguno', '- none yet', '- ninguno..']) {
    const { created } = planCode(plan('### Código nuevo', bullet));
    assert.deepEqual([created.none, created.unfilled], [false, [2]], JSON.stringify(bullet));
  }
});

test('R2: los problemas de una lista salen ordenados por línea, mezclando rutas y viñetas sin rellenar', async (t) => {
  const root = await tempDir(t, 'chalc-plancode-');
  await mkdir(join(root, 'src'), { recursive: true });
  await writeFile(join(root, 'src', 'ya.js'), '', 'utf8');
  const text = plan('### Código que se toca', '- `src/ya.js`', '- `src/falta.js`', '- `<ruta>`', '- `src/otra.js`', '', '### Código nuevo', '- ninguno');
  const problems = await planCodeProblems(root, { dir: 'specs/001-x', files: { 'plan.md': text } });
  assert.deepEqual(problems.map((p) => [p.line, p.rule]), [
    [3, RULES.planCodeNotFound], [4, RULES.planCodeUnfilled], [5, RULES.planCodeNotFound]
  ]);
  assert.ok(problems.every((p) => p.file === 'specs/001-x/plan.md'));
});

test('R2: una carpeta no es un archivo que se toca, y lo «nuevo» no puede ser una carpeta que ya existe', async (t) => {
  const root = await tempDir(t, 'chalc-plancode-');
  await mkdir(join(root, 'src'), { recursive: true });
  const text = plan('### Código que se toca', '- `src`', '', '### Código nuevo', '- `src`');
  const problems = await planCodeProblems(root, { dir: 'specs/001-x', files: { 'plan.md': text } });
  assert.deepEqual(problems.map((p) => p.rule), [RULES.planCodeNotFound, RULES.planCodeExists]);
});

test('R2: sin carpeta de spec, sin plan o sin archivos no hay nada que comprobar', async (t) => {
  const root = await tempDir(t, 'chalc-plancode-');
  assert.deepEqual(await planCodeProblems(root, { dir: '', files: { 'plan.md': '# x' } }), []);
  assert.deepEqual(await planCodeProblems(root, { dir: 'specs/001-x', files: { 'plan.md': null } }), []);
  assert.deepEqual(await planCodeProblems(root, { dir: 'specs/001-x', files: {} }), []);
  assert.deepEqual(await planCodeProblems(root, { dir: 'specs/001-x' }), []);
  // Sin `approved` declarado la spec cuenta como NO aprobada: se comprueba.
  assert.equal((await planCodeProblems(root, { dir: 'specs/001-x', files: { 'plan.md': '# Plan' } })).length, 2);
});
