// Spec 044 R30, R33–R35. Mismo presupuesto y estado persistente desde el tablero y la CLI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { aiPlan, executeAI, finishedRun, progressOf } from '../catalog/evals/lib/aiplan.mjs';

const item = { kind: 'skill', id: 'notas', paths: ['.claude/skills/notas/SKILL.md'] };
const queries = Array.from({ length: 16 }, (_, i) => ({ query: 'pedido ' + i, should: i < 8 }));
const id = '20261222-120000-abcxyz';
const record = { id, target: item, status: 'done', assistant: 'x', finishedAt: '2026-12-22', trials: [{ trajectory: { costUsd: 0.2 } }] };

test('R33, R34: coste, selección y avance desde el disco', async t => {
  const root = await tempDir(t);
  const opts = { root, item, queries, yes: true };
  assert.equal(await progressOf(root, item, 'author'), null);
  assert.equal(await finishedRun(root, item), null);
  assert.deepEqual(await executeAI('queries', { ...opts, yes: 1 }), { ok: false, reason: 'needs-approval' });
  assert.equal((await executeAI('author', { ...opts, item: { ...item, id: '../escape' } })).reason, 'unsafe-path');
  const newer = '20261222-130000-abcdef';
  const other = '20261222-140000-abcdef';
  await writeFiles(root, {
    [item.paths[0]]: '---\ndescription: antes\n---\nFin',
    ['.chalc/evals-out/runs/' + id + '.json']: JSON.stringify(record),
    ['.chalc/evals-out/runs/' + newer + '.json']: JSON.stringify({ ...record, id: newer, status: 'cancelled' }),
    ['.chalc/evals-out/runs/' + other + '.json']: JSON.stringify({ ...record, id: other, target: { kind: 'agent', id: item.id } })
  });
  assert.equal(await finishedRun(root, item), id);
  assert.equal(await finishedRun(root, item, id), id);
  assert.equal(await finishedRun(root, item, newer), null);
  assert.equal(await finishedRun(root, item, other), null);
  assert.deepEqual(await aiPlan(root, 'other'), { assistant: 'other', queryCount: 0, runs: 1, runsPerQuery: 3, rewrites: 0, costEstimate: null });
  const plan = await aiPlan(root, 'x', 16);
  assert.ok(Math.abs(plan.costEstimate - 39) < 1e-6);
  assert.deepEqual([plan.runs, plan.rewrites], [192, 3]);
  const runQuery = async ({ query, description }) => description === 'nueva' && Number(query.split(' ')[1]) < 8;
  const snapshots = [];
  const rewrite = async () => { snapshots.push(await progressOf(root, item, 'optimize')); return 'nueva'; };
  const result = await executeAI('optimize', { ...opts, runQuery, rewrite });
  assert.equal(result.n, 1);
  assert.deepEqual(snapshots, [{ action: 'optimize', history: [result.history[0]], status: 'running' }]);
  const saved = JSON.parse(await readFile(join(root, '.chalc/evals-out/optimize/skill.notas.json')));
  assert.deepEqual(saved, { action: 'optimize', history: result.history, status: 'done', n: 1, best: result.best });
  assert.equal((await executeAI('optimize', { ...opts, runQuery: async () => { throw Error(); } })).reason, 'env-error');
  assert.equal((await executeAI('author', opts)).reason, 'env-error');
  assert.deepEqual(await progressOf(root, item, 'author'), {
    action: 'author', status: 'failed', reason: 'env-error', detail: 'judge-unavailable', history: []
  });
});
