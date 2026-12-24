// Spec 044, R42 y R24 (brief 41) — acciones `create`, `form` y `edit` del tablero sobre el servidor real.
//
// Contrato (plan.md, «Contrato del brief 41»): `POST /evals/create { id, form }` → 200 `{ ok, file }` o
// 400 `{ error: 'invalid-form', errors }`; `POST /evals/form { file }` → `{ id, form, revision }` o
// `{ id, readonly: true }`; `POST /evals/edit { file, form, revision }` → 200 · 409 `stale-preview` ·
// 400 `read-only`. Solo estas acciones admiten un objeto `form` en el cuerpo.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { request } from 'node:http';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { createLiveServer } from '../catalog/live/server.mjs';
import { readEvalFile } from '../catalog/evals/lib/evalfile.mjs';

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

async function board(t) {
  const root = await tempDir(t, 'chalc-044-manual-live-');
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'claude', lang: 'es' }),
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.claude/skills/release-notes/SKILL.md': '---\nname: release-notes\ndescription: Notas de versión\n---\nx',
    '.claude/skills/clean-code/SKILL.md': '---\nname: clean-code\ndescription: Código limpio\n---\nx',
    '.chalc/evals/equipped.json': JSON.stringify({ version: 1, items: [{ kind: 'skill', id: 'clean-code', path: '.claude/skills/clean-code/SKILL.md', hash: 'x' }] }),
    'evals/relevance.json': JSON.stringify({ include: [], exclude: ['skill:clean-code'] })
  });
  const spawned = [];
  const live = await createLiveServer({ root, idleMs: 60_000, spawnRun: (args) => { spawned.push(args); } });
  t.after(() => live.close());
  const page = await http(live.url);
  const token = /<meta name="chalc-token" content="([0-9a-f]{64})">/.exec(page.body)?.[1];
  const origin = live.url.replace(/\/$/, '');
  const post = async (action, payload, extra = {}) => {
    const res = await http(live.url, {
      method: 'POST', path: `/evals/${action}`,
      headers: { 'content-type': 'application/json', origin, 'x-chalc-token': token, ...extra },
      body: typeof payload === 'string' ? payload : JSON.stringify(payload)
    });
    let data = null;
    try { data = JSON.parse(res.body); } catch { /* cuerpo no JSON */ }
    return { status: res.status, data };
  };
  return { root, post, spawned };
}

function form(extra = {}) {
  return {
    name: 'sin-commit', prompt: 'Prepara las notas de la versión 2.1.', expected: 'Notas agrupadas.',
    expectations: ['Agrupa los cambios por tipo'], files: [{ path: 'registro.txt', content: 'fix: total\n' }],
    checks: [{ kind: 'output-contains', value: 'Notas' }], usesTarget: true, baseline: true, trials: 1, ...extra
  };
}

const FILE = 'evals/release-notes/sin-commit.eval.yaml';

test('R42: create valida en el servidor, escribe la eval sin IA y no sobrescribe', async (t) => {
  const { root, post, spawned } = await board(t);
  const bad = await post('create', { id: 'skill:release-notes', form: form({ name: 'Mal Nombre', expectations: [] }) });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.data, { error: 'invalid-form', errors: [{ field: 'name', code: 'invalid-name' }, { field: 'expectations', code: 'required' }] });
  assert.equal(existsSync(join(root, 'evals', 'release-notes')), false);
  const ok = await post('create', { id: 'skill:release-notes', form: form() });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.deepEqual(ok.data, { ok: true, file: FILE });
  const read = await readEvalFile(root, FILE);
  assert.equal(read.value.cases[0].prompt, 'Prepara las notas de la versión 2.1.');
  const before = await readFile(join(root, 'evals', 'release-notes', 'sin-commit.eval.yaml'), 'utf8');
  const again = await post('create', { id: 'release-notes', form: form({ prompt: 'Otro encargo' }) });
  assert.equal(again.status, 400);
  assert.deepEqual(again.data, { error: 'invalid-form', errors: [{ field: 'name', code: 'exists' }] });
  assert.equal(await readFile(join(root, 'evals', 'release-notes', 'sin-commit.eval.yaml'), 'utf8'), before);
  assert.deepEqual(spawned, [], 'sin IA ni procesos');
});

test('R42: create rechaza command, allow y setup, elementos desconocidos o no relevantes y cuerpos sin formulario', async (t) => {
  const { root, post } = await board(t);
  const id = 'skill:release-notes';
  for (const extra of [{ allow: ['node x.js'] }, { setup: { commands: ['node x.js'] } }, { commands: ['x'] }, { command: 'x' }]) {
    const res = await post('create', { id, form: form(extra) });
    assert.equal(res.status, 400);
    assert.deepEqual(res.data.errors, [{ field: 'checks', code: 'command-not-allowed' }], JSON.stringify(extra));
  }
  const cmd = await post('create', { id, form: form({ checks: [{ kind: 'command', value: 'rm -rf .', run: 'rm -rf .' }] }) });
  assert.deepEqual(cmd.data.errors, [{ field: 'checks', index: 0, code: 'command-not-allowed' }]);
  assert.deepEqual((await post('create', { id: 'skill:no-existe', form: form() })).data, { error: 'unknown-item' });
  assert.deepEqual((await post('create', { id: 'skill:clean-code', form: form() })).data, { error: 'not-relevant' });
  for (const body of [{ id }, { id, form: 'texto' }, { id, form: [form()] }, { id, form: null }]) {
    const res = await post('create', body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const proto = await post('create', `{"id":"${id}","form":{"name":"a","__proto__":{"x":1}}}`);
  assert.deepEqual([proto.status, proto.data], [400, { error: 'invalid-json' }]);
  const deep = await post('create', { id, form: form({ files: [{ path: 'a.txt', content: { más: { hondo: { aún: 1 } } } }] }) });
  assert.deepEqual([deep.status, deep.data], [400, { error: 'invalid-json' }]);
  assert.equal(existsSync(join(root, 'evals', 'release-notes')), false);
});

test('R24: create, form y edit exigen token y origen; form solo se admite en create y edit', async (t) => {
  const { root, post } = await board(t);
  const payload = { id: 'skill:release-notes', form: form() };
  assert.equal((await post('create', payload, { 'x-chalc-token': '' })).status, 403);
  assert.equal((await post('create', payload, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await post('edit', { file: FILE, form: form(), revision: 'x' }, { 'x-chalc-token': 'a'.repeat(64) })).status, 403);
  assert.equal((await post('form', { file: FILE }, { host: 'evil.example:80' })).status, 403);
  assert.equal(existsSync(join(root, 'evals', 'release-notes')), false);
  const other = await post('draft', payload);
  assert.deepEqual([other.status, other.data], [400, { error: 'invalid-json' }]);
  const big = await post('create', { id: 'skill:release-notes', form: form({ prompt: 'x'.repeat(70 * 1024) }) });
  assert.equal(big.status, 413);
  // R43: `context` es una lista plana de hasta 10 rutas; cualquier otra forma se rechaza al leer el cuerpo.
  assert.equal((await post('lint', { context: ['a.md', 'b.md'] })).status, 200);
  assert.deepEqual((await post('lint', { context: Array(11).fill('a.md') })).data, { error: 'invalid-json' });
  assert.deepEqual((await post('lint', { context: [{ path: 'a.md' }] })).data, { error: 'invalid-json' });
});

test('R42: form abre la eval con su huella y edit solo escribe si no cambió en disco', async (t) => {
  const { root, post } = await board(t);
  await post('create', { id: 'skill:release-notes', form: form() });
  const full = join(root, 'evals', 'release-notes', 'sin-commit.eval.yaml');
  const opened = await post('form', { file: FILE });
  assert.equal(opened.status, 200);
  assert.deepEqual(Object.keys(opened.data).sort(), ['form', 'id', 'revision']);
  assert.deepEqual([opened.data.id, opened.data.form], ['skill:release-notes', form()]);
  assert.match(opened.data.revision, /^[0-9a-f]{64}$/);
  const edited = form({ expectations: ['Agrupa por tipo', 'Cita la versión'], trials: 3, baseline: false });
  const saved = await post('edit', { file: FILE, form: edited, revision: opened.data.revision });
  assert.deepEqual([saved.status, saved.data], [200, { ok: true, file: FILE }]);
  assert.deepEqual((await post('form', { file: FILE })).data.form, edited);
  const now = await readFile(full, 'utf8');
  const stale = await post('edit', { file: FILE, form: form(), revision: opened.data.revision });
  assert.deepEqual([stale.status, stale.data], [409, { error: 'stale-preview' }]);
  const missing = await post('edit', { file: FILE, form: form() });
  assert.deepEqual([missing.status, missing.data], [409, { error: 'stale-preview' }]);
  const fresh = (await post('form', { file: FILE })).data.revision;
  const invalid = await post('edit', { file: FILE, form: form({ prompt: '' }), revision: fresh });
  assert.deepEqual([invalid.status, invalid.data], [400, { error: 'invalid-form', errors: [{ field: 'prompt', code: 'required' }] }]);
  assert.equal(await readFile(full, 'utf8'), now);
  for (const file of ['../fuera.eval.yaml', 'evals/release-notes/no-existe.eval.yaml', 'package.json', 7]) {
    assert.deepEqual((await post('form', { file })).data, { error: 'invalid-file' }, String(file));
    assert.deepEqual((await post('edit', { file, form: form(), revision: fresh })).data, { error: 'invalid-file' }, String(file));
  }
});

test('R42: una eval con campos que el formulario no representa se abre en solo lectura y no se edita', async (t) => {
  const { root, post } = await board(t);
  await post('create', { id: 'skill:release-notes', form: form() });
  const full = join(root, 'evals', 'release-notes', 'sin-commit.eval.yaml');
  const text = (await readFile(full, 'utf8')).replace(/^timeout: 300$/m, 'timeout: 90');
  assert.ok(text.includes('timeout: 90'));
  await writeFile(full, text);
  const opened = await post('form', { file: FILE });
  assert.deepEqual([opened.status, opened.data], [200, { id: 'skill:release-notes', readonly: true }]);
  const { createHash } = await import('node:crypto');
  const revision = createHash('sha256').update(await readFile(full)).digest('hex');
  const res = await post('edit', { file: FILE, form: form(), revision });
  assert.deepEqual([res.status, res.data], [400, { error: 'read-only' }]);
  assert.equal(await readFile(full, 'utf8'), text);
});
