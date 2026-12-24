// Spec 044, Bloque 2 — hallazgos MEDIO de la revisión final (R6, R8, R27b).
//
// Contrato añadido:
// - `parseYamlSubset`: `|+` al final del archivo no añade saltos de más; dentro de `>`, una línea más sangrada que
//   el bloque se rechaza con `unsupported` (no se pliega en silencio); una lista compacta anidada (`- - x`) se
//   rechaza con `unsupported`. Siempre con su línea.
// - `evals.mjs new` con un `name`/`description` de skill enorme o con controles: termina en poco tiempo, no lanza
//   (main devuelve un código) y no saca controles crudos a la terminal; si escribe borradores, son válidos.

import test from 'node:test';
import assert from 'node:assert/strict';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { parseYamlSubset, readEvalFile, listEvalFiles } from '../catalog/evals/lib/evalfile.mjs';
import { lintEval } from '../catalog/evals/lib/evallint.mjs';

test('R6: `|+` al final del archivo conserva exactamente los saltos del bloque', () => {
  assert.deepEqual(parseYamlSubset('p: |+\n  a\n'), { ok: true, value: { p: 'a\n' } });
  assert.deepEqual(parseYamlSubset('p: |+\n  a\n\nq: 1\n'), { ok: true, value: { p: 'a\n\n', q: 1 } });
});

test('R6: líneas más sangradas dentro de `>` y listas compactas anidadas se rechazan con su línea', () => {
  for (const [text, line] of [
    ['p: >\n  a\n    b\n  c\n', 3],
    ['r:\n  - - a\n', 2],
    ['cases:\n  - - id: x\n', 2]
  ]) {
    const res = parseYamlSubset(text);
    assert.equal(res.ok, false, `${JSON.stringify(text)} → ${JSON.stringify(res)}`);
    assert.equal(res.code, 'unsupported', JSON.stringify(res));
    assert.equal(res.line, line, JSON.stringify(res));
  }
});

for (const [words, prefix] of [[9000, '\u001b[31mROJO\u001b]0;PWNED\u0007 '], [4000, '']]) {
  test(`R8, R27b: \`new\` con nombre de ${words} palabras${prefix ? ' y controles' : ''} termina rápido, sin lanzar ni sacar controles crudos`, async (t) => {
    const root = await tempDir(t, 'chalc-044-b2rev-');
    const name = `${prefix}${'a '.repeat(words)}b`;
    await writeFiles(root, {
      '.chalc/gate.json': JSON.stringify({ language: 'es' }),
      '.claude/skills/esc/SKILL.md': `---\nname: ${JSON.stringify(name)}\ndescription: ${JSON.stringify('a '.repeat(60000))}\n---\nx\n`
    });
    const lines = [];
    const started = Date.now();
    const code = await main({ argv: ['node', 'evals.mjs', 'new', 'skill:esc'], cwd: root, write: (l) => lines.push(l), launch: async () => null });
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 15000, `tardó ${elapsed} ms`);
    assert.ok(code === 0 || code === 1, `código ${code}`);
    const text = lines.join('\n');
    assert.equal(/[\u0007\u001b]/.test(text), false, 'controles crudos en la terminal');
    for (const rel of await listEvalFiles(root)) {
      const read = await readEvalFile(root, rel);
      assert.equal(read.ok, true, rel);
      assert.deepEqual(lintEval(read.value, rel), [], rel);
    }
  });
}
