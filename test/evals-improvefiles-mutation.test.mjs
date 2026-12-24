// Spec 044, R52 (brief 44). Lo que propone la IA al mejorar un elemento: qué archivos puede escribir y qué se rechaza
// entero. La propuesta es texto de un tercero: nunca sale de la carpeta de la skill ni deja nada a medias.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { applyFiles } from '../catalog/evals/lib/improvefiles.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const DIR = '.claude/skills/notas';
const MAIN = `${DIR}/SKILL.md`;
const SKILL = { kind: 'skill', id: 'notas', paths: [MAIN] };
const UNSAFE = { ok: false, reason: 'unsafe-path' };
const text = (path, content = 'nuevo') => ({ path, content });

async function setup(t, files = {}) {
  const workspace = await tempDir(t, 'chalc-044-improve-');
  await writeFiles(workspace, { [MAIN]: 'antes', ...files });
  const apply = (proposed, { item = SKILL, sent = [MAIN] } = {}) => (
    applyFiles({ workspace, item, sources: sent.map((path) => ({ path })), files: proposed })
  );
  const read = (path) => readFile(join(workspace, ...path.split('/')), 'utf8');
  return { workspace, apply, read };
}

test('R52: escribe los archivos enviados y documentación nueva dentro de la skill, también en subcarpetas', async (t) => {
  const { apply, read } = await setup(t);
  const names = ['a.md', 'b.mdc', 'c.txt', 'd.json', 'e.yaml', 'f.yml', 'g.toml', 'H.MD', 'ref/uno/dos.md'];
  assert.deepEqual(await apply([text(MAIN, 'después'), ...names.map((n) => text(`${DIR}/${n}`, n))]), { ok: true });
  assert.equal(await read(MAIN), 'después');
  for (const name of names) assert.equal(await read(`${DIR}/${name}`), name);
});

test('R52: un archivo enviado en la raíz del espacio se puede reescribir', async (t) => {
  const { apply, read } = await setup(t, { 'AGENTS.md': 'antes' });
  const item = { kind: 'instructions', id: 'AGENTS.md', paths: ['AGENTS.md'] };
  assert.deepEqual(await apply([text('AGENTS.md')], { item, sent: ['AGENTS.md'] }), { ok: true });
  assert.equal(await read('AGENTS.md'), 'nuevo');
});

test('R52: un archivo nuevo ejecutable, sin extensión o que la disimula se rechaza', async (t) => {
  const { apply } = await setup(t);
  for (const name of ['x.sh', 'x.mjs', 'x.md.sh', 'x', 'md', 'x.py']) assert.deepEqual(await apply([text(`${DIR}/${name}`)]), UNSAFE, name);
});

test('R52: fuera de la carpeta de la skill, o con una ruta que la disfraza, no se escribe', async (t) => {
  const { apply, workspace } = await setup(t, { 'docs/guia.md': 'x' });
  const paths = [
    'nuevo.md', 'docs/nuevo.md', '.claude/skills/notas-otra/x.md', `otra/${DIR}/x.md`, `../${DIR}/x.md`, `/${DIR}/x.md`,
    `${DIR}/../otra/x.md`, `${DIR}/./x.md`, `${DIR}//x.md`, `${DIR}/a\\b.md`, `${DIR}/CON.md`, `${DIR}/a:b.md`, `${DIR}/a\0.md`, ''
  ];
  for (const path of paths) assert.deepEqual(await apply([text(path)]), UNSAFE, JSON.stringify(path));
  assert.deepEqual((await readdir(workspace)).sort(), ['.claude', 'docs']);
  assert.deepEqual(await readdir(join(workspace, '.claude', 'skills')), ['notas']);
});

test('R52: haber enviado el archivo no hace buena una ruta que sale del espacio', async (t) => {
  const { apply } = await setup(t);
  for (const path of ['../fuera.md', '/fuera.md', 'a\\b.md', 'a/../../fuera.md']) {
    assert.deepEqual(await apply([text(path)], { sent: [path] }), UNSAFE, path);
  }
});

test('R52: solo la carpeta del SKILL.md admite archivos nuevos, y solo si el elemento es una skill', async (t) => {
  const { apply, read } = await setup(t, { 'docs/guia.md': 'x' });
  const linked = { ...SKILL, paths: ['docs/guia.md', MAIN] };
  assert.deepEqual(await apply([text('docs/nuevo.md')], { item: linked }), UNSAFE);
  assert.deepEqual(await apply([text(`${DIR}/nuevo.md`)], { item: linked }), { ok: true });
  assert.equal(await read(`${DIR}/nuevo.md`), 'nuevo');
  assert.deepEqual(await apply([text(`${DIR}/otro.md`)], { item: { ...SKILL, kind: 'agent' } }), UNSAFE);
});

test('R52: un archivo que ya estaba y no se envió entero no se pisa', async (t) => {
  const { apply, read } = await setup(t, { [`${DIR}/grande.md`]: 'original' });
  assert.deepEqual(await apply([text(`${DIR}/grande.md`)]), UNSAFE);
  assert.equal(await read(`${DIR}/grande.md`), 'original');
});

test('R52: con un solo archivo inválido no se aplica ninguno', async (t) => {
  const { apply, read } = await setup(t);
  assert.deepEqual(await apply([text(MAIN), text('../fuera.md')]), UNSAFE);
  assert.deepEqual(await apply([text(MAIN), text(`${DIR}/x.md`, 'a\0b')]), UNSAFE);
  assert.equal(await read(MAIN), 'antes');
});

test('R52: una propuesta sin la forma esperada se rechaza como ilegible', async (t) => {
  const { apply, read } = await setup(t);
  const bad = [undefined, null, 'x', { length: 1 }, [], [null], [{}], [{ path: MAIN }], [{ content: 'x' }], [{ path: 1, content: 'x' }], [text(MAIN, 5)], [text(MAIN), null]];
  for (const files of bad) assert.deepEqual(await apply(files), { ok: false, reason: 'unparseable' }, JSON.stringify(files));
  assert.equal(await read(MAIN), 'antes');
});

test('R52: hasta 20 archivos y 256 KB en total, contados en bytes; uno más se rechaza', async (t) => {
  const { apply, read } = await setup(t);
  const many = (n) => Array.from({ length: n }, (_, i) => text(`${DIR}/n${i}.md`, 'x'));
  const TOO_LARGE = { ok: false, reason: 'too-large' };
  assert.deepEqual(await apply(many(21)), TOO_LARGE);
  assert.deepEqual(await apply([text(MAIN, 'ñ'.repeat(128 * 1024)), text(`${DIR}/x.md`, 'x')]), TOO_LARGE);
  assert.equal(await read(MAIN), 'antes');
  assert.deepEqual(await apply(many(20)), { ok: true });
  assert.deepEqual(await apply([text(MAIN, 'ñ'.repeat(128 * 1024))]), { ok: true });
});

test('R52: una carpeta de la skill que es un enlace hacia fuera no recibe archivos', async (t) => {
  const { apply, workspace } = await setup(t);
  const outside = await tempDir(t, 'chalc-044-outside-');
  await mkdir(join(outside, 'sub'));
  await symlink(outside, join(workspace, DIR, 'ref'), 'junction');
  assert.deepEqual(await apply([text(`${DIR}/ref/x.md`)]), UNSAFE);
  assert.deepEqual(await apply([text(`${DIR}/ref/sub/x.md`)]), UNSAFE);
  assert.deepEqual([await readdir(outside), await readdir(join(outside, 'sub'))], [['sub'], []]);
});
