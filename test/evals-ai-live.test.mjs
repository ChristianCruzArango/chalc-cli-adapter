// Spec 044, ampliación «evaluador con IA» — R29 (resumen de lo detectado y acción principal) y R33–R35 en el tablero:
// las acciones con IA nunca se lanzan sin `confirm`; con él, el CLI corre aparte con --yes. `accept` es local.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { request } from 'node:http';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { createLiveServer } from '../catalog/live/server.mjs';
import { evalsStateOf } from '../catalog/live/lib/evalsstate.mjs';
import { createRun, finishRun } from '../catalog/evals/lib/runstore.mjs';
import { LABELS } from '../catalog/live/lib/labels.mjs';

const NOW = () => new Date('2026-12-22T15:00:00.000Z');
const CASE = { name: 'notas', prompt: 'Prepara las notas', expected: 'Lista', expectations: ['Incluye PM-101'], files: { 'backlog.json': '{}' }, checks: [] };

function http(url, { method = 'GET', path = '/', headers = {}, body } = {}) {
  return new Promise((done, fail) => {
    const u = new URL(url);
    const req = request({ host: u.hostname, port: u.port, path, method, headers }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => done({ status: res.statusCode, body: text }));
    });
    req.on('error', fail);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

async function project(t) {
  const root = await tempDir(t, 'chalc-044-ailive-');
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'claude', lang: 'es' }),
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.claude/skills/release-notes/SKILL.md': '---\nname: release-notes\ndescription: Notas\n---\nx',
    '.claude/skills/otra/SKILL.md': '---\nname: otra\ndescription: Otra\n---\nx',
    '.claude/agents/revisor-planos.md': '---\nname: revisor-planos\ndescription: Revisa\n---\nx',
    'AGENTS.md': '# Reglas del equipo\nUsa siempre pnpm.\n',
    'evals/release-notes/typical.eval.json': JSON.stringify({ name: 'n', type: 'capability', target: 'skill:release-notes', trials: 1, cases: [{ name: 'a', prompt: 'P', checks: [{ id: 'x', kind: 'diff-empty' }] }] }),
    '.chalc/evals-out/proposals/skill.otra/1.json': JSON.stringify({ item: { kind: 'skill', id: 'otra' }, cases: [CASE], costUsd: 0.1, createdAt: '2026-12-22T15:00:00.000Z' })
  });
  return root;
}

async function board(t, root) {
  const spawned = [];
  const live = await createLiveServer({ root, idleMs: 60_000, spawnRun: (args) => { spawned.push(args); } });
  t.after(() => live.close());
  const page = await http(live.url);
  const token = /<meta name="chalc-token" content="([0-9a-f]{64})">/.exec(page.body)?.[1];
  const origin = live.url.replace(/\/$/, '');
  const post = (action, payload, extra = {}) => http(live.url, {
    method: 'POST', path: `/evals/${action}`,
    headers: { 'content-type': 'application/json', origin, 'x-chalc-token': token, ...extra },
    body: JSON.stringify(payload)
  });
  return { post, spawned };
}

test('R29: el estado resume lo detectado por tipo, las genéricas y cuántas tienen eval, y lista las propuestas', async (t) => {
  const root = await project(t);
  const state = await evalsStateOf(root);
  assert.deepEqual(state.summary.own, { skill: 2, agent: 1, instructions: 1, mcp: 0, command: 0, hook: 0 });
  assert.equal(state.summary.withEvals, 1);
  assert.equal(typeof state.summary.generic, 'number');
  const otra = state.relevant.find((i) => i.id === 'otra');
  assert.deepEqual(otra.proposals.map((p) => [p.n, p.cases]), [[1, ['notas']]]);
});

test('R29: labels es/en tienen el texto de la acción principal «Crear evals con IA» y del resumen', () => {
  for (const lang of ['es', 'en']) {
    assert.equal(typeof LABELS[lang].evals.authorAi, 'string', lang);
    assert.equal(typeof LABELS[lang].evals.detected, 'string', lang);
  }
  assert.deepEqual(Object.keys(LABELS.es.evals).sort(), Object.keys(LABELS.en.evals).sort());
});

test('R35: author, improve-ai, queries y optimize sin confirm → 400 needs-approval y nada se lanza', async (t) => {
  const root = await project(t);
  const { id: runId } = await createRun(root, { target: { kind: 'skill', id: 'release-notes' }, evalFile: 'evals/release-notes/typical.eval.json', assistant: 'claude', total: 1, now: NOW });
  await finishRun(root, runId, { status: 'done', now: NOW });
  const { post, spawned } = await board(t, root);
  for (const [action, body] of [
    ['author', { id: 'skill:otra' }],
    ['improve-ai', { id: 'skill:release-notes', runId }],
    ['queries', { id: 'skill:release-notes' }],
    ['optimize', { id: 'skill:release-notes', queries: 1 }]
  ]) {
    const res = await post(action, body);
    assert.equal(res.status, 400, `${action}: ${res.body}`);
    assert.equal(JSON.parse(res.body).error, 'needs-approval', action);
  }
  assert.deepEqual(spawned, []);
});

test('R30, R33, R34: con confirm lanzan el CLI aparte con --yes; ids o corridas inválidos → 400', async (t) => {
  const root = await project(t);
  const { id: runId } = await createRun(root, { target: { kind: 'skill', id: 'release-notes' }, evalFile: 'evals/release-notes/typical.eval.json', assistant: 'claude', total: 1, now: NOW });
  await finishRun(root, runId, { status: 'done', now: NOW });
  const { post, spawned } = await board(t, root);
  assert.equal((await post('author', { id: 'skill:no-existe', confirm: true })).status, 400);
  assert.equal((await post('author', { id: 'skill:clean-code', confirm: true })).status, 400, 'solo relevantes');
  assert.equal((await post('improve-ai', { id: 'skill:release-notes', runId: '../../x', confirm: true })).status, 400);
  assert.equal((await post('queries', { id: 'agent:revisor-planos', confirm: true })).status, 400, 'activación solo para skills');
  assert.equal((await post('optimize', { id: 'skill:release-notes', queries: 'x', confirm: true })).status, 400);
  assert.deepEqual(spawned, []);
  assert.equal((await post('author', { id: 'skill:otra', confirm: true })).status, 202);
  assert.equal((await post('improve-ai', { id: 'skill:release-notes', runId, confirm: true })).status, 202);
  assert.equal((await post('queries', { id: 'skill:release-notes', confirm: true })).status, 202);
  assert.equal((await post('optimize', { id: 'skill:release-notes', queries: 1, confirm: true })).status, 202);
  assert.deepEqual(spawned, [
    ['author', 'skill:otra', '--yes'],
    ['improve', 'skill:release-notes', '--ai', '--run', runId, '--yes'],
    ['queries', 'skill:release-notes', '--yes'],
    ['optimize', 'skill:release-notes', '--queries', '1', '--yes']
  ]);
});

test('R30: accept escribe las evals de la propuesta sin IA (200) y no sobrescribe', async (t) => {
  const root = await project(t);
  const { post, spawned } = await board(t, root);
  const res = await post('accept', { id: 'skill:otra', n: 1 });
  assert.equal(res.status, 200, res.body);
  assert.deepEqual(JSON.parse(res.body).written, ['evals/otra/notas.eval.yaml']);
  assert.ok(existsSync(join(root, 'evals', 'otra', 'notas.eval.yaml')));
  const again = await post('accept', { id: 'skill:otra', n: 1 });
  assert.deepEqual(JSON.parse(again.body).kept, ['evals/otra/notas.eval.yaml']);
  assert.equal((await post('accept', { id: 'skill:otra', n: 7 })).status, 400);
  assert.deepEqual(spawned, []);
});
