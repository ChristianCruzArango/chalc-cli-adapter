// Spec 044, T30. Mismos POST protegidos que en el servidor, sin abrir puertos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { handleEvalsPost } from '../catalog/live/lib/evalsactions.mjs';
import { evalsStateOf } from '../catalog/live/lib/evalsstate.mjs';

const id = 'skill:notas';
const runId = '20261222-120000-abcxyz';
const item = { kind: 'skill', id: 'notas' };
const path = '.claude/skills/notas/SKILL.md';
const queries = Array.from({ length: 17 }, (_, i) => ({ query: 'pedido ' + i, should: i < 8 }));
const c = { name: 'caso', prompt: 'Prepara', expected: 'Lista', expectations: ['Cita'], files: { 'a.txt': '<b>' }, checks: [] };
const proposal = { item, cases: [c, { ...c, name: 'otro' }] };
const directory = '.chalc/evals-out/proposals/skill.notas';
const diagnosis = { verdict: 'fail', findings: [{ id: 'x', code: 'siempre-falla', text: 'Cita' }] };
const run = { id: runId, status: 'done', target: item, diagnosis, assistant: 'claude', trials: [{ trajectory: { costUsd: 1 } }] };

async function board(t) {
  const root = await tempDir(t);
  await writeFiles(root, {
    [path]: '---\nname: notas\ndescription: antes\n---\n',
    '.claude/agents/revisa.md': 'agente', '.chalc.json': '{"target":"claude"}',
    [directory + '/1.json']: JSON.stringify(proposal),
    [directory + '/queries-1.json']: JSON.stringify({ item, queries }),
    ['.chalc/evals-out/runs/' + runId + '.json']: JSON.stringify(run)
  });
  const token = '0'.repeat(64), spawned = [];
  const ctx = { root, port: 1024, token, lang: async () => 'es', spawnRun: args => { spawned.push(args); } };
  const post = (action, data = {}, headers) => {
    const req = Readable.from([Buffer.from(JSON.stringify({ id, ...data }))]);
    req.headers = { 'content-type': 'application/json', host: 'localhost:1024', origin: 'http://localhost:1024', 'x-chalc-token': token, ...headers };
    return handleEvalsPost(req, action, ctx);
  };
  return { root, ctx, post, spawned };
}

test('R29, R32–34: el sondeo muestra resumen, nombres, consultas, diagnóstico y candidato explicado', async t => {
  const { root } = await board(t);
  const score = { iteration: 0, description: 'antes', train: 0, test: 0.5 };
  const best = { ...score, iteration: 1, description: 'después', train: 1, test: 1 };
  const optimize = { status: 'done', n: 1, history: [score, best], best };
  const dir = '.chalc/evals-out/candidates/skill.notas/1/';
  await writeFiles(root, {
    [dir + path]: 'después', [dir + 'rationale.json']: JSON.stringify({ runId, rationale: 'por qué', changes: ['cambio'] }),
    '.chalc/evals-out/optimize/skill.notas.json': JSON.stringify(optimize),
    '.chalc/evals-out/ai/skill.notas.json': '{"action":"improve-ai","status":"failed","reason":"no-change"}',
    'evals/notas/caso.eval.yaml': 'a'
  });
  const state = await evalsStateOf(root);
  assert.deepEqual(state.summary, { own: { skill: 1, agent: 1, instructions: 0, hook: 0, command: 0, mcp: 0 }, generic: 0, withEvals: 1 });
  assert.deepEqual(state.runs[0].diagnosis, diagnosis);
  const skill = state.relevant.find(row => row.id === 'notas');
  assert.deepEqual(skill.proposals, [{ n: 1, cases: ['caso', 'otro'] }]);
  assert.deepEqual(skill.batches, [{ n: 1, queries }]);
  assert.deepEqual(skill.optimize, optimize);
  assert.equal(skill.ai.reason, 'no-change');
  assert.equal(skill.improvements[0].rationale, 'por qué');
  assert.equal(skill.improvements[0].n, 1);
  assert.match(skill.improvements[0].diff[0].diff, /\+después/);
});

test('R30, R35: revisar, aceptar algunos nombres, conservar y descartar', async t => {
  const { root, post, spawned } = await board(t);
  const { body } = await post('review', { n: 1 });
  assert.deepEqual(body.cases, proposal.cases);
  assert.equal(body.revision.length, 64);
  assert.equal((await post('accept', { n: 1, revision: 'vieja' })).status, 409);
  for (const names of [[], [1], ['otro', {}], 'otro', ['inexistente']]) assert.equal((await post('accept', { n: 1, names })).status, 400);
  const res = await post('accept', { n: 1, names: ['otro'], revision: body.revision });
  assert.deepEqual(res, { status: 200, body: { ok: true, written: ['evals/notas/otro.eval.yaml'], kept: [] } });
  assert.match(await readFile(join(root, 'evals/notas/otro.eval.yaml'), 'utf8'), /Cita/);
  assert.deepEqual((await post('accept', { n: 1 })).body.kept, res.body.written);
  assert.equal((await post('discard', { n: 1 })).status, 200);
  assert.equal((await evalsStateOf(root)).relevant.find(row => row.id === 'notas').proposals, undefined);
  assert.equal((await post('accept', { n: 3 })).status, 400);
  assert.deepEqual(spawned, []);
});

test('R33–R35: revisión, planes, protecciones y argumentos exactos', async t => {
  const { ctx, post, spawned, root } = await board(t);
  for (const [action, data, args] of [
    ['author', {}, ['author',id]], ['queries', {}, ['queries',id]], ['improve-ai', { runId }, ['improve',id,'--ai','--run',runId]],
    ['optimize', { queries: 1 }, ['optimize',id,'--queries','1']]
  ]) {
    const preview = await post(action, data);
    assert.equal(preview.status, 400);
    const { plan, revision, error } = preview.body;
    assert.equal(error, 'needs-approval');
    assert.equal(revision.length, 64);
    const opt = action === 'optimize';
    // R43: crear evals son 2 llamadas (elegir contexto y redactar) cuando el usuario no indica contexto.
    const calls = action === 'author' ? 2 : 1;
    assert.deepEqual(plan, { assistant: 'claude', queryCount: opt ? 17 : 0, runsPerQuery: 3, runs: opt ? 204 : calls, rewrites: opt ? 3 : 0,
      costEstimate: opt ? 207 : calls, ...(action === 'author' && { context: [] }) });
    assert.equal((await post(action, { ...data, confirm: 'true' })).status, 400);
    assert.equal((await post(action, { ...data, revision: 'x', confirm: true })).status, 409);
    assert.equal((await post(action, { ...data, revision, confirm: true })).status, 202);
    assert.deepEqual(spawned.pop(), [...args, '--yes']);
    assert.equal((await post(action, { ...data, confirm: true }, { origin: 'http://example.com' })).status, 403);
  }
  for (const [action, data] of [['author', { id: 'nadie' }], ['queries', { id: 'agent:revisa' }], ['optimize', { queries: '1' }],
    ['optimize', { queries: 0 }], ['optimize', { queries: 21 }], ['improve-ai', { runId: '../x' }], ['improve-ai', { id: 'agent:revisa', runId }]]) {
    assert.equal((await post(action, { ...data, confirm: true })).status, 400);
  }
  assert.deepEqual(spawned, []);
  ctx.spawnRun = () => ({ ok: false, error: 'spawn-failed' });
  assert.equal((await post('author', { confirm: true })).body.error, 'spawn-failed');
  await writeFile(join(root, '.chalc.json'), '{}');
  assert.equal((await post('author')).body.error, 'no-assistant');
});
