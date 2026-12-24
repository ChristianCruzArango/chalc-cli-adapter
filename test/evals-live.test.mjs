// Spec 044, Bloque 7, T19 + T20 — pestaña Evals de chalc-live: estado sincronizado (R22) y acciones seguras (R23, R24).
//
// Contrato (plan.md, «Contrato del bloque 7») sobre `catalog/live/server.mjs` (`createLiveServer`, `buildState`),
// `catalog/live/lib/evalsstate.mjs` y `catalog/live/lib/labels.mjs`. Token en la página como
// `<meta name="chalc-token" content="<64 hex>">`; `createLiveServer({ spawnRun })` inyectable.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { request } from 'node:http';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { buildState, createLiveServer } from '../catalog/live/server.mjs';
import { evalsStateOf } from '../catalog/live/lib/evalsstate.mjs';
import { LABELS } from '../catalog/live/lib/labels.mjs';
import { pageHtml } from '../catalog/live/lib/page.mjs';
import { createRun, recordTrial, readRun } from '../catalog/evals/lib/runstore.mjs';
import { runEval } from '../catalog/evals/lib/runner.mjs';
import { assistantFor } from '../catalog/evals/lib/assistants/index.mjs';

const NOW = () => new Date('2026-12-22T15:00:00.000Z');

function http(url, { method = 'GET', path = '/', headers = {}, body } = {}) {
  return new Promise((done, fail) => {
    const u = new URL(url);
    const req = request({ host: u.hostname, port: u.port, path, method, headers }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => done({ status: res.statusCode, headers: res.headers, body: text }));
    });
    req.on('error', fail);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

async function project(t) {
  const root = await tempDir(t, 'chalc-044-live-');
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'claude', lang: 'es' }),
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.claude/skills/release-notes/SKILL.md': '---\nname: release-notes\ndescription: Notas de versión\n---\nx',
    'evals/release-notes/typical.eval.json': JSON.stringify({ name: 'n', type: 'capability', target: 'skill:release-notes', trials: 1, cases: [{ name: 'a', prompt: 'P', checks: [{ id: 'x', kind: 'diff-empty' }] }] }),
    'evals/relevance.json': JSON.stringify({ include: [], exclude: [] })
  });
  return root;
}

async function board(t, root, opts = {}) {
  const spawned = [];
  const live = await createLiveServer({ root, idleMs: 60_000, spawnRun: (args) => { spawned.push(args); }, ...opts });
  t.after(() => live.close());
  const page = await http(live.url);
  const token = /<meta name="chalc-token" content="([0-9a-f]{64})">/.exec(page.body)?.[1];
  const origin = live.url.replace(/\/$/, '');
  const post = (action, payload, extra = {}) => http(live.url, {
    method: 'POST', path: `/evals/${action}`,
    headers: { 'content-type': 'application/json', origin, 'x-chalc-token': token, ...extra },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload)
  });
  return { live, token, post, spawned, origin };
}

test('R22: el estado trae la sección evals (relevantes con sus evals, genéricos) y refleja corridas en curso sin recargar', async (t) => {
  const root = await project(t);
  const first = await evalsStateOf(root);
  assert.deepEqual(first.relevant.map((i) => [i.kind, i.id, i.evals]), [['skill', 'release-notes', 1]]);
  assert.deepEqual(first.runs, []);
  const { id } = await createRun(root, { target: { kind: 'skill', id: 'release-notes' }, evalFile: 'evals/release-notes/typical.eval.json', assistant: 'claude', total: 2, now: NOW });
  await recordTrial(root, id, { case: 'a', attempt: 1, variant: 'with', outcome: 'pass', results: [], output: '', trajectory: {} });
  const state = await buildState(root);
  assert.ok(state.evals, 'buildState añade evals');
  assert.deepEqual(state.evals.runs.map((r) => [r.id, r.status, r.progress]), [[id, 'running', { done: 1, total: 2 }]]);
});

test('R22: GET /evals/run/<id>.json da el detalle de la corrida; ids raros dan 404', async (t) => {
  const root = await project(t);
  const { id } = await createRun(root, { target: { kind: 'skill', id: 'release-notes' }, evalFile: 'e', assistant: 'claude', total: 1, now: NOW });
  const { live } = await board(t, root);
  const ok = await http(live.url, { path: `/evals/run/${id}.json` });
  assert.equal(ok.status, 200);
  assert.equal(JSON.parse(ok.body).id, id);
  for (const bad of ['..%2F..%2Fetc', 'x', `${id}.json/../a`]) assert.equal((await http(live.url, { path: `/evals/run/${bad}.json` })).status, 404, bad);
});

test('R24: el token va solo en la página (64 hex, distinto por arranque), nunca en /state.json', async (t) => {
  const root = await project(t);
  const a = await board(t, root);
  const b = await board(t, root);
  assert.match(a.token ?? '', /^[0-9a-f]{64}$/);
  assert.notEqual(a.token, b.token);
  const state = await http(a.live.url, { path: '/state.json' });
  assert.equal(state.status, 200);
  assert.ok(!state.body.includes(a.token), 'el token no se filtra por el estado');
});

test('R24: acciones sin token, con otro token, otro Origin, sin Origin u otro Host se rechazan sin efectos', async (t) => {
  const root = await project(t);
  const { post } = await board(t, root);
  const payload = { id: 'release-notes', action: 'exclude' };
  assert.equal((await post('relevance', payload, { 'x-chalc-token': '' })).status, 403);
  assert.equal((await post('relevance', payload, { 'x-chalc-token': 'a'.repeat(64) })).status, 403);
  assert.equal((await post('relevance', payload, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await post('relevance', payload, { origin: '' })).status, 403);
  assert.equal((await post('relevance', payload, { host: 'evil.example:80' })).status, 403);
  assert.deepEqual(JSON.parse(await readFile(join(root, 'evals/relevance.json'), 'utf8')), { include: [], exclude: [] });
});

test('R24: cuerpo demasiado grande, JSON roto o acción desconocida → 413/400/404 sin efectos; POST / sigue siendo 405', async (t) => {
  const root = await project(t);
  const { post, live } = await board(t, root);
  assert.equal((await post('relevance', JSON.stringify({ id: 'release-notes', action: 'exclude', pad: 'x'.repeat(70 * 1024) }))).status, 413);
  assert.equal((await post('relevance', '{roto')).status, 400);
  assert.equal((await post('borrar-todo', {})).status, 404);
  assert.equal((await post('__proto__', {})).status, 404);
  assert.equal((await http(live.url, { method: 'POST', path: '/' })).status, 405);
  assert.deepEqual(JSON.parse(await readFile(join(root, 'evals/relevance.json'), 'utf8')), { include: [], exclude: [] });
});

test('R23: con token y origen válidos — incluir/excluir, crear borrador y validar', async (t) => {
  const root = await project(t);
  const { post } = await board(t, root);
  const rel = await post('relevance', { id: 'release-notes', action: 'exclude' });
  assert.equal(rel.status, 200, rel.body);
  assert.ok(JSON.parse(await readFile(join(root, 'evals/relevance.json'), 'utf8')).exclude.includes('skill:release-notes'));
  await post('relevance', { id: 'release-notes', action: 'include' });
  const draft = await post('draft', { id: 'release-notes' });
  assert.equal(draft.status, 200, draft.body);
  assert.ok(existsSync(join(root, 'evals/release-notes/trigger.eval.yaml')));
  const lint = await post('lint', {});
  assert.equal(lint.status, 200);
  assert.deepEqual(JSON.parse(lint.body).errors, []);
  assert.equal((await post('relevance', { id: 'no-existe', action: 'exclude' })).status, 400);
});

test('R23, R12: plan devuelve el resumen; run sin confirmación → 400; con ella lanza el CLI aparte con --yes; rutas libres no', async (t) => {
  const root = await project(t);
  const { post, spawned } = await board(t, root);
  const plan = await post('plan', { file: 'evals/release-notes/typical.eval.json' });
  assert.equal(plan.status, 200, plan.body);
  assert.equal(JSON.parse(plan.body).runs, 1);
  assert.equal((await post('run', { file: 'evals/release-notes/typical.eval.json' })).status, 400);
  assert.deepEqual(spawned, []);
  for (const file of ['../fuera.eval.json', '/etc/passwd', 'evals/../package.json', 'evals/x/no-existe.eval.json']) {
    assert.equal((await post('run', { file, confirm: true })).status, 400, file);
  }
  assert.deepEqual(spawned, []);
  const ok = await post('run', { file: 'evals/release-notes/typical.eval.json', confirm: true });
  assert.equal(ok.status, 202, ok.body);
  assert.deepEqual(spawned, [['run', 'evals/release-notes/typical.eval.json', '--yes']]);
});

test('R23, R13: cancel deja la marca y el runner que la vigila cancela la corrida', { skip: process.platform === 'win32' }, async (t) => {
  const root = await project(t);
  const tools = await tempDir(t, 'chalc-044-live-tools-');
  const { writeFile } = await import('node:fs/promises');
  const hang = join(tools, 'hang.cjs');
  await writeFile(hang, 'setInterval(() => {}, 1000); process.stdin.resume();\n');
  const assistant = { ...assistantFor('claude'), bin: process.execPath, command: ({ prompt }) => ({ file: process.execPath, args: [hang], stdin: prompt }) };
  const item = { kind: 'skill', id: 'release-notes', paths: ['.claude/skills/release-notes/SKILL.md'] };
  const value = { name: 'n', type: 'capability', target: 'skill:release-notes', trials: 2, timeout: 60, cases: [{ name: 'a', prompt: 'P', checks: [{ id: 'x', kind: 'diff-empty' }] }] };
  const pending = runEval({ root, evalFile: 'e', value, item, assistant, watchCancel: true });
  const { post } = await board(t, root);
  const runsDir = join(root, '.chalc', 'evals-out', 'runs');
  const { readdir } = await import('node:fs/promises');
  const deadline = Date.now() + 15000;
  let runId = '';
  while (!runId && Date.now() < deadline) {
    const names = existsSync(runsDir) ? (await readdir(runsDir)).filter((n) => n.endsWith('.json')) : [];
    runId = names[0]?.replace(/\.json$/, '') ?? '';
    if (!runId) await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal((await post('cancel', { runId: '../../x' })).status, 400);
  assert.equal((await post('cancel', { runId })).status, 200);
  const { id } = await pending;
  assert.equal((await readRun(root, id)).status, 'cancelled');
});

test('R22, R27: la página tiene la pestaña Evals en es y en, con paridad de claves', () => {
  assert.ok(LABELS.es.sections.evals && LABELS.en.sections.evals);
  assert.deepEqual(Object.keys(LABELS.es.evals ?? {}).sort(), Object.keys(LABELS.en.evals ?? {}).sort());
  assert.ok(Object.keys(LABELS.es.evals ?? {}).length > 0);
  for (const lang of ['es', 'en']) assert.ok(pageHtml(lang).includes(LABELS[lang].sections.evals), lang);
});
