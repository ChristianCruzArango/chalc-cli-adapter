// R26, R27 y R35. Los nuevos argumentos de aprobación no cambian los comandos de sesión y puntuación.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { main } from '../catalog/evals/evals.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';

const t = MESSAGES.es;
async function project(tc) {
  const root = await tempDir(tc);
  await writeFiles(root, { '.chalc/gate.json': '{"language":"es"}' });
  const cli = async (...args) => {
    const lines = [];
    const code = await main({ cwd: root, argv: ['node', 'evals.mjs', ...args], write: line => lines.push(line), launch: async () => null });
    return [code, ...lines];
  };
  return { root, cli };
}

test('R27: listado, carpeta ocupada y comparación con etiqueta de varias palabras', async tc => {
  const { root, cli } = await project(tc);
  assert.deepEqual(await cli('compare'), [0, t.noRuns]);
  assert.match((await cli('list')).join('\n'), /dato-inventado.*\n  Trampa/i);
  assert.deepEqual(await cli('prepare', 'x', '--out', 'test'), [1, t.unknownCase('x')]);
  assert.deepEqual(await cli('score', 'x'), [1, t.usage]);
  const cmd = ['prepare', 'dato-inventado', '--out', 'banco'];
  assert.deepEqual(await cli(...cmd), [0, t.prepared('dato-inventado', 'banco')]);
  assert.deepEqual(await cli(...cmd), [1, t.notEmpty('banco')]);
  assert.match(await readFile(join(root, 'banco', 'TASK.md'), 'utf8'), /^# .+\n\n.+/);
  const result = await cli('score','dato-inventado','--dir','banco','--label','varias palabras');
  assert.equal(result[0], 0);
  assert.equal(result.at(-1), t.savedIn);
  assert.equal(result.at(-2), t.total + ': 5/10 · 50 %');
  const [code, ...comparison] = await cli('compare');
  assert.equal(code, 0);
  assert.match(comparison.join('\n'), /etiqueta +caso +corridas +media\nvarias palabras +dato-inventado +1 +50 %$/);
});

test('R26: se conserva el modo sesión y la validación antes de lanzar', async tc => {
  const { root, cli } = await project(tc);
  const dir = await tempDir(tc);
  const file = 'evals/carta/a.eval.json';
  const doc = { name: 'carta', type: 'capability', target: 'skill:carta', trials: 1,
    cases: [{ name: 'c', prompt: 'Prepara', checks: [{ id: 'x', kind: 'diff-empty' }] }] };
  const save = value => writeFiles(root, { [file]: JSON.stringify(value) });
  await save(doc);
  assert.deepEqual(await cli('run', file), [1, t.useSessionMode]);
  const prepare = ['session','prepare',file,'--out',dir];
  assert.deepEqual(await cli(...prepare), [0, t.sessionPrepared(1, dir)]);
  assert.deepEqual(await cli(...prepare), [1, t.notEmpty(dir)]);
  const score = ['session','score',file,'--dir',dir];
  assert.equal((await cli(...score))[0], 0);
  await save({ ...doc, setup: { commands: ['node --version'] } });
  assert.deepEqual(await cli(...prepare), [0, 'node --version', t.sessionNeedsYes]);
  await save({ ...doc, cases: [{ ...doc.cases[0], checks: [{ kind: 'command', run: 'node --version', id: 'cmd' }] }] });
  assert.deepEqual(await cli(...score), [0, 'node --version', t.sessionNeedsYes]);
  await save({});
  const lint = await cli('lint');
  assert.equal(lint[0], 1);
  assert.match(lint[1], /evals\/carta\/a.eval.json/);
  assert.deepEqual(await cli(...prepare), lint);
  assert.deepEqual(await cli('run', file), lint);
});
