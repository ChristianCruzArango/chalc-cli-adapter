// Spec 044, R43 (brief 41) — «Crear evals con IA» con archivos de contexto desde el tablero, sobre el servidor real.
// El plan anuncia 2 llamadas (elegir contexto y redactar) o 1 si el usuario da el contexto; las rutas se
// validan con las reglas de `userContext` y viajan al CLI como `--context`. La revisión muestra las rutas usadas.

import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { createLiveServer } from '../catalog/live/server.mjs';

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

async function board(t, files = {}) {
  const root = await tempDir(t, 'chalc-044-context-live-');
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'claude', lang: 'es' }),
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.claude/skills/release-notes/SKILL.md': '---\nname: release-notes\ndescription: Notas de versión\n---\nx',
    'src/changelog.mjs': 'export const notas = [];\n',
    'docs/guia.md': '# Guía\n',
    '.env': 'TOKEN=secreto\n',
    ...files
  });
  const spawned = [];
  const live = await createLiveServer({ root, idleMs: 60_000, spawnRun: (args) => { spawned.push(args); } });
  t.after(() => live.close());
  const page = await http(live.url);
  const token = /<meta name="chalc-token" content="([0-9a-f]{64})">/.exec(page.body)?.[1];
  const origin = live.url.replace(/\/$/, '');
  const post = async (action, payload) => {
    const res = await http(live.url, {
      method: 'POST', path: `/evals/${action}`,
      headers: { 'content-type': 'application/json', origin, 'x-chalc-token': token }, body: JSON.stringify(payload)
    });
    return { status: res.status, data: JSON.parse(res.body) };
  };
  return { root, post, spawned };
}

test('R43: sin contexto el plan anuncia 2 llamadas y trae el árbol para autocompletar, sin secretos', async (t) => {
  const { post, spawned } = await board(t);
  const res = await post('author', { id: 'skill:release-notes' });
  assert.equal(res.status, 400);
  assert.equal(res.data.error, 'needs-approval');
  assert.equal(res.data.plan.runs, 2);
  assert.ok(res.data.tree.includes('src/changelog.mjs'), JSON.stringify(res.data.tree));
  assert.ok(!res.data.tree.includes('.env'), 'un secreto no se ofrece como contexto');
  assert.deepEqual(spawned, []);
  const ok = await post('author', { id: 'skill:release-notes', confirm: true, revision: res.data.revision });
  assert.equal(ok.status, 202);
  assert.deepEqual(spawned, [['author', 'skill:release-notes', '--yes']]);
});

test('R43: con contexto del usuario el plan anuncia 1 llamada y las rutas viajan al CLI como --context', async (t) => {
  const { post, spawned } = await board(t);
  const context = ['src/changelog.mjs', './docs/guia.md'];
  const res = await post('author', { id: 'skill:release-notes', context });
  assert.equal(res.data.error, 'needs-approval');
  assert.equal(res.data.plan.runs, 1);
  assert.deepEqual(res.data.plan.context, ['src/changelog.mjs', 'docs/guia.md']);
  // La huella cubre el contexto: aprobar con otra lista no vale.
  const stale = await post('author', { id: 'skill:release-notes', context: ['src/changelog.mjs'], confirm: true, revision: res.data.revision });
  assert.equal(stale.status, 409);
  assert.deepEqual(spawned, []);
  const ok = await post('author', { id: 'skill:release-notes', context, confirm: true, revision: res.data.revision });
  assert.equal(ok.status, 202, JSON.stringify(ok.data));
  assert.deepEqual(spawned, [['author', 'skill:release-notes', '--context', 'src/changelog.mjs', '--context', 'docs/guia.md', '--yes']]);
});

test('R43: un contexto con secretos, fuera del proyecto, inexistente o excesivo se rechaza sin lanzar nada', async (t) => {
  const { post, spawned } = await board(t);
  for (const context of [['.env'], ['../fuera.txt'], ['no-existe.md'], ['.git/config']]) {
    const res = await post('author', { id: 'skill:release-notes', context, confirm: true });
    assert.equal(res.status, 400, context[0]);
    assert.equal(res.data.error, 'invalid-context', context[0]);
  }
  const many = await post('author', { id: 'skill:release-notes', context: Array.from({ length: 11 }, () => 'src/changelog.mjs') });
  assert.equal(many.status, 400);
  // El contexto solo existe para crear evals: en otras acciones no cambia nada.
  const other = await post('queries', { id: 'skill:release-notes', context: ['src/changelog.mjs'], confirm: true });
  assert.equal(other.status, 202);
  assert.deepEqual(spawned, [['queries', 'skill:release-notes', '--yes']]);
});

test('R43: al revisar una propuesta se devuelven las rutas usadas como contexto, no su contenido', async (t) => {
  const proposal = {
    item: { kind: 'skill', id: 'release-notes' }, context: ['src/changelog.mjs'], costUsd: 0.1, createdAt: '2026-12-23T10:00:00.000Z',
    cases: [{ name: 'notas', prompt: 'Resume los cambios de la versión.', expected: 'Un resumen.', expectations: ['Agrupa por tipo'], files: {}, checks: [] }]
  };
  const { post } = await board(t, { '.chalc/evals-out/proposals/skill.release-notes/1.json': JSON.stringify(proposal) });
  const res = await post('review', { id: 'skill:release-notes', n: 1 });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.deepEqual(res.data.context, ['src/changelog.mjs']);
  assert.ok(!JSON.stringify(res.data).includes('export const notas'));
});
