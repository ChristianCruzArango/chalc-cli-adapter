// Spec 044, R26–R35. Revisión de CLI desde la propuesta hasta el diff y la aplicación local.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';

const t = MESSAGES.en;
const path = '.claude/skills/notas/SKILL.md';
const text = '---\nname: carta\ndescription: inicio\n---\nFin';
const key = 'skill:notas';
const file = 'evals/notas/caso.eval.yaml';
const id = '20261222-120000-abcxyz';
const c = { name: 'caso', prompt: 'Prepara', expected: 'Lista', expectations: ['Cita'], files: {} };
async function setup(tc) {
  const root = await tempDir(tc);
  await writeFiles(root, {
    [path]: text,
    ['.chalc/evals-out/runs/' + id + '.json']: JSON.stringify({ id, target: { kind: 'skill', id: 'notas' }, status: 'done',
      // R44 (brief 42): mejorar solo admite corridas con fallos de un caso de mejora; «caso» lo es por el reparto.
      evalFile: file, trials: [{ case: 'caso', variant: 'with', attempt: 1, outcome: 'fail', results: [], output: '' }], finishedAt: '2026-12-22', passRate: 0.5 })
  });
  const assistant = { id: 'x', command: () => ({ file: process.execPath, args: ['--version'] }), parse: () => ({
    output: JSON.stringify({ cases: [c, { ...c, name: 'otra' }] })
  }) };
  async function cli(...argv) {
    const lines = [];
    const code = await main({ argv: ['node', 'evals.mjs', ...argv], cwd: root, assistant, write: s => lines.push(s) });
    return [code, ...lines];
  }
  return { cli, root, assistant };
}

test('R30, R33: crear, seleccionar, comparar y aplicar la copia revisada', async tc => {
  const { cli, root } = await setup(tc);
  assert.deepEqual(await cli('author', key), [0, t.planHeader('x'), t.authorPlan(key), t.planCost(t.costUnknown), t.planConfirm]);
  assert.deepEqual(await cli('author', key, '--yes'), [0, t.aiWaiting(10), t.proposalSaved('.chalc/evals-out/proposals/skill.notas/1.json', t.costUnknown),
    'caso — Prepara', 'otra — Prepara', t.proposalAccept(key, 1)]);
  assert.deepEqual(await cli('accept', key, '1', '--case', 'caso'), [0, t.evalWritten(file)]);
  assert.deepEqual(await cli('accept', key, '1'), [0, t.evalWritten('evals/notas/otra.eval.yaml'), t.evalKept(file)]);
  assert.deepEqual(await cli('lint'), [0, t.lintOk(2)]);
  assert.deepEqual(await cli('improve', key, '--ai'), [0, t.planHeader('x'), t.improvePlan(key, id), t.planCost(t.costUnknown), t.planConfirm]);
  const dir = '.chalc/evals-out/candidates/skill.notas/1';
  assert.deepEqual(await cli('improve', key), [0, t.candidateCreated(dir, 1)]);
  assert.deepEqual(await cli('apply', key, '1'), [0, t.candidateUnchanged, t.applyNeedsYes]);
  await writeFile(join(root, dir, path), text + '!');
  assert.deepEqual(await cli('apply', key, '1'), [0, t.candidateStatuses.modified + ' ' + path, '-Fin\n+Fin!', t.applyNeedsYes]);
  const [code, candidate, header, counts, splits, cost, judge, warning, confirm] = await cli('run', file, '--candidate', '1', '--model', 'modelo');
  // R49 (brief 42): el plan dice además los casos y los intentos de cada partición.
  assert.equal(splits, t.datasets.planSplits({ train: { cases: 1, trials: 1 }, test: { cases: 0, trials: 0 } }));
  assert.deepEqual([code, candidate, header, counts, cost, judge, warning, confirm], [0, t.planCandidate(1), t.planHeader('x', 'modelo'),
    t.planCounts(1, 1, 1, 2, true), t.planCost(t.costUnknown), t.planJudge(2), t.planHooksWarning, t.planConfirm]);
  assert.deepEqual(await cli('apply', key, '1', '--yes'), [0, t.candidateApplied(1, 1)]);
  assert.equal(await readFile(join(root, path), 'utf8'), text + '!');
});

test('R26, R27: rutas de inventario, borradores y planes inválidos', async tc => {
  const { cli, root } = await setup(tc);
  assert.deepEqual(await cli('inventory'), [0, t.inventoryRelevant, '  [skill] notas (' + path + ') «carta» — ' + t.noEvals]);
  assert.deepEqual(await cli('relevance', '--exclude', 'notas'), [0, t.relevanceUpdated('exclude', key)]);
  assert.deepEqual(await cli('author', 'notas'), [1, t.draftNotRelevant(key)]);
  assert.deepEqual(await cli('relevance', '--include', key), [0, t.relevanceUpdated('include', key)]);
  assert.deepEqual(await cli('new', 'desconocido'), [1, t.unknownItem('desconocido')]);
  assert.equal((await cli('new', 'notas'))[0], 0);
  const [, line] = await cli('inventory', '--json');
  const parsed = JSON.parse(line);
  assert.equal(parsed.overrides.status, 'ok');
  assert.equal(parsed.items[0].lastRun.passRate, 0.5);
  assert.ok((await cli('inventory')).at(-1).includes(t.lastRun(50)));
  await writeFiles(root, { '.claude/agents/notas.md': 'agente' });
  assert.deepEqual(await cli('author', 'notas'), [1, t.ambiguousItem('notas', ['agent:notas', key])]);
  for (const args of [[], ['bad'], ['run'], ['new'], ['relevance'], ['relevance','--include','--exclude'], ['accept', key, '21'],
    ['accept', key, '1', '--case'], ['accept', key, '1', '--case','--yes'], ['apply', key, '0'], ['apply', key, '1', '--no'],
    ['author', key, '--yes', '--yes'], ['run', file, '--candidate', '0'], ['improve', key, '--yes'], ['session', 'otro', file, '--dir', 'd']]) {
    assert.deepEqual(await cli(...args), [1, t.usage], String(args));
  }
});
