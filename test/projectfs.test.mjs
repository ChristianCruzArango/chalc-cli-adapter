// Spec 045 (equipar sin escribir a través de enlaces) — tests Red de la puerta de escritura `lib/projectfs.mjs`.
//
// Contrato fijado por estos tests:
// - `writeProjectFile(root, absPath, content, { append })` → `{ ok: true }` o `{ ok: false, rel, reason }`; nunca lanza.
//   Escribe solo si la carpeta destino, resuelta, queda dentro del proyecto y el destino no es un enlace ni una carpeta.
//   Las carpetas que faltan se crean sin atravesar enlaces que salgan del proyecto; un enlace de carpeta interno vale.
// - `ensureProjectDir(root, absPath)` → mismo criterio para carpetas.
// - `removeProjectPath(root, absPath)` → borra dentro del proyecto; un enlace se borra a sí mismo, nunca su destino.

import test from 'node:test';
import assert from 'node:assert/strict';
import { lstat, mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';

const POSIX_ONLY = { skip: process.platform === 'win32' };
const projectfs = () => import(new URL('../lib/projectfs.mjs', import.meta.url).href);

async function sandbox(t) {
  const base = await tempDir(t, 'chalc-045-pfs-');
  const root = join(base, 'proj');
  const outside = join(base, 'fuera');
  await mkdir(root, { recursive: true });
  await mkdir(outside, { recursive: true });
  await writeFile(join(outside, 'victima.txt'), 'VICTIMA');
  return { root, outside };
}

test('R1: escribe un archivo nuevo creando las carpetas que faltan', async (t) => {
  const { writeProjectFile } = await projectfs();
  const { root } = await sandbox(t);
  const target = join(root, '.claude', 'agents', 'revisor.md');
  assert.deepEqual(await writeProjectFile(root, target, 'hola'), { ok: true });
  assert.equal(await readFile(target, 'utf8'), 'hola');
  assert.deepEqual(await writeProjectFile(root, target, 'otra'), { ok: true }, 'sobrescribir un archivo regular vale');
  assert.equal(await readFile(target, 'utf8'), 'otra');
  assert.deepEqual(await writeProjectFile(root, target, '+', { append: true }), { ok: true });
  assert.equal(await readFile(target, 'utf8'), 'otra+');
});

test('R2: destino enlazado fuera, enlazado dentro, carpeta o con «..» no se escribe y no lanza', POSIX_ONLY, async (t) => {
  const { writeProjectFile } = await projectfs();
  const { root, outside } = await sandbox(t);
  await mkdir(join(root, 'a'), { recursive: true });
  await writeFile(join(root, 'interno.txt'), 'INTERNO');
  await symlink(join(outside, 'victima.txt'), join(root, 'a', 'fuera.md'));
  await symlink(join(root, 'interno.txt'), join(root, 'a', 'dentro.md'));
  await mkdir(join(root, 'a', 'carpeta.md'));

  for (const [name, options] of [['fuera.md', {}], ['fuera.md', { append: true }], ['dentro.md', {}], ['carpeta.md', {}]]) {
    const result = await writeProjectFile(root, join(root, 'a', name), 'MAL', options);
    assert.equal(result.ok, false, name);
    assert.equal(result.rel, `a/${name}`);
    assert.equal(typeof result.reason, 'string');
  }
  const escape = await writeProjectFile(root, join(root, '..', 'fuera', 'nuevo.txt'), 'MAL');
  assert.equal(escape.ok, false);
  assert.equal(await readFile(join(outside, 'victima.txt'), 'utf8'), 'VICTIMA');
  assert.equal(await readFile(join(root, 'interno.txt'), 'utf8'), 'INTERNO');
  assert.ok((await lstat(join(root, 'a', 'fuera.md'))).isSymbolicLink(), 'el enlace sigue siendo enlace');
  assert.deepEqual((await readdir(outside)).sort(), ['victima.txt']);
});

test('R1, R3: una carpeta enlazada dentro del proyecto vale; una enlazada fuera no se atraviesa', async (t) => {
  const { writeProjectFile, ensureProjectDir } = await projectfs();
  const { root, outside } = await sandbox(t);
  await mkdir(join(root, '.agents', 'skills'), { recursive: true });
  await mkdir(join(root, '.claude'), { recursive: true });
  await symlink(join(root, '.agents', 'skills'), join(root, '.claude', 'skills'), 'junction');
  await symlink(outside, join(root, '.claude', 'agents'), 'junction');

  assert.deepEqual(await writeProjectFile(root, join(root, '.claude', 'skills', 'x', 'SKILL.md'), 'ok'), { ok: true });
  assert.equal(await readFile(join(root, '.agents', 'skills', 'x', 'SKILL.md'), 'utf8'), 'ok');

  assert.equal((await writeProjectFile(root, join(root, '.claude', 'agents', 'rev.md'), 'MAL')).ok, false);
  assert.equal((await writeProjectFile(root, join(root, '.claude', 'agents', 'sub', 'rev.md'), 'MAL')).ok, false);
  assert.equal((await ensureProjectDir(root, join(root, '.claude', 'agents', 'nueva'))).ok, false);
  assert.deepEqual((await readdir(outside)).sort(), ['victima.txt'], 'nada se crea fuera');
});

test('R4: borrar un enlace borra el enlace y nunca su destino; fuera del proyecto no se borra', async (t) => {
  const { removeProjectPath } = await projectfs();
  const { root, outside } = await sandbox(t);
  await mkdir(join(root, '.chalc'), { recursive: true });
  await symlink(outside, join(root, '.chalc', 'skills'), 'junction');
  assert.equal((await removeProjectPath(root, join(root, '.chalc', 'skills'))).ok, true);
  await assert.rejects(lstat(join(root, '.chalc', 'skills')));
  assert.equal(await readFile(join(outside, 'victima.txt'), 'utf8'), 'VICTIMA');

  assert.equal((await removeProjectPath(root, join(outside, 'victima.txt'))).ok, false);
  assert.equal((await removeProjectPath(root, join(root, '..', 'fuera'))).ok, false);
  assert.equal(await readFile(join(outside, 'victima.txt'), 'utf8'), 'VICTIMA');
});
